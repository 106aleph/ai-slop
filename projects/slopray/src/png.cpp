#include "render.hpp"
#include <array>

// PNG を、ライブラリなしで書く。縮めるのは、決まった符号と、すぐ前と同じ並びだけ。
namespace {
void big(std::vector<std::uint8_t>& out, std::uint32_t n) { for (int s = 24; s >= 0; s -= 8) out.push_back(static_cast<std::uint8_t>(n >> s)); }

std::uint32_t crc(const std::uint8_t* data, std::size_t size) {
    std::uint32_t c = ~0u;
    for (std::size_t i = 0; i < size; i++) {
        c ^= data[i];
        for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xedb88320u & (0u - (c & 1)));
    }
    return ~c;
}

void chunk(std::vector<std::uint8_t>& out, const char* name, const std::vector<std::uint8_t>& body) {
    big(out, static_cast<std::uint32_t>(body.size()));
    const auto start = out.size();
    out.insert(out.end(), name, name + 4);
    out.insert(out.end(), body.begin(), body.end());
    big(out, crc(out.data() + start, out.size() - start));
}

class Bits {
public:
    explicit Bits(std::vector<std::uint8_t>& out) : out_(out) {}
    void put(std::uint32_t value, int count) { for (int i = 0; i < count; i++) bit(value >> i & 1); }
    void code(std::uint32_t value, int count) { for (int i = count - 1; i >= 0; i--) bit(value >> i & 1); }
    void letter(int symbol) {
        if (symbol < 144) code(0x30 + symbol, 8);
        else if (symbol < 256) code(0x190 + symbol - 144, 9);
        else if (symbol < 280) code(symbol - 256, 7);
        else code(0xc0 + symbol - 280, 8);
    }
    void flush() { while (used_) bit(0); }
private:
    void bit(std::uint32_t b) {
        if (!used_) out_.push_back(0);
        out_.back() |= static_cast<std::uint8_t>(b << used_);
        used_ = (used_ + 1) % 8;
    }
    std::vector<std::uint8_t>& out_;
    int used_ = 0;
};

std::vector<std::uint8_t> zlib(const std::vector<std::uint8_t>& data) {
    std::vector<std::uint8_t> out{0x78, 0x01};
    Bits bits(out);
    bits.put(1, 1);
    bits.put(1, 2);
    std::vector<long> last(1 << 15, -1);
    const auto size = static_cast<long>(data.size());
    const auto hash = [&](long i) { return ((data[i] | data[i + 1] << 8 | static_cast<std::uint32_t>(data[i + 2]) << 16) * 2654435761u) >> 17; };
    for (long i = 0; i < size;) {
        long length = 0, distance = 0;
        if (i + 3 <= size) {
            const long old = last[hash(i)];
            last[hash(i)] = i;
            if (old >= 0 && i - old <= 32768) {
                while (length < 258 && i + length < size && data[old + length] == data[i + length]) length++;
                distance = i - old;
            }
        }
        if (length < 3) { bits.letter(data[i++]); continue; }
        int symbol = 257, extra = 0;
        long base = 3;
        // 長さの区切りは、8 つ目からは 4 つごとに倍の幅になる
        if (length == 258) { symbol = 285; base = 258; }
        else for (;; symbol++) {
            extra = symbol < 265 ? 0 : (symbol - 261) / 4;
            if (length < base + (1L << extra)) break;
            base += 1L << extra;
        }
        bits.letter(symbol);
        bits.put(static_cast<std::uint32_t>(length - base), extra);
        int place = 0;
        for (base = 1;; place++) {
            extra = place < 4 ? 0 : place / 2 - 1;
            if (distance < base + (1L << extra)) break;
            base += 1L << extra;
        }
        bits.code(place, 5);
        bits.put(static_cast<std::uint32_t>(distance - base), extra);
        i += length;
    }
    bits.letter(256);
    bits.flush();
    std::uint32_t a = 1, b = 0;
    for (const auto byte : data) { a = (a + byte) % 65521; b = (b + a) % 65521; }
    big(out, b << 16 | a);
    return out;
}
} // namespace

std::vector<std::uint8_t> encode_png(const std::vector<std::uint8_t>& rgb, int width, int height) { return encode_png(std::vector<std::vector<std::uint8_t>>(1, rgb), width, height, 0); }

std::vector<std::uint8_t> encode_png(const std::vector<std::vector<std::uint8_t>>& frames, int width, int height, int wait) {
    std::vector<std::uint8_t> out{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}, head;
    big(head, width);
    big(head, height);
    head.insert(head.end(), {8, 2, 0, 0, 0});
    chunk(out, "IHDR", head);
    const bool moving = frames.size() > 1;
    std::uint32_t order = 0;
    if (moving) {
        std::vector<std::uint8_t> film;
        big(film, static_cast<std::uint32_t>(frames.size()));
        big(film, 0);
        chunk(out, "acTL", film);
    }
    const std::size_t row = static_cast<std::size_t>(width) * 3;
    for (std::size_t i = 0; i < frames.size(); i++) {
        const auto& rgb = frames[i];
        std::vector<std::uint8_t> body;
        for (int y = 0; y < height; y++) {
            // 左の点との差にすると、よく縮む
            body.push_back(1);
            for (std::size_t x = 0; x < row; x++) body.push_back(static_cast<std::uint8_t>(rgb[y * row + x] - (x >= 3 ? rgb[y * row + x - 3] : 0)));
        }
        auto packed = zlib(body);
        if (moving) {
            std::vector<std::uint8_t> control;
            big(control, order++);
            big(control, width);
            big(control, height);
            big(control, 0);
            big(control, 0);
            control.insert(control.end(), {static_cast<std::uint8_t>(wait >> 8), static_cast<std::uint8_t>(wait), 1000 >> 8, 1000 & 255, 0, 0});
            chunk(out, "fcTL", control);
        }
        // 動く PNG を知らない人には、1 コマ目だけが見える
        if (i == 0) { chunk(out, "IDAT", packed); continue; }
        std::vector<std::uint8_t> numbered;
        big(numbered, order++);
        numbered.insert(numbered.end(), packed.begin(), packed.end());
        chunk(out, "fdAT", numbered);
    }
    chunk(out, "IEND", {});
    return out;
}
