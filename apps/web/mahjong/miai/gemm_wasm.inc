// Mikiri の gemm.cpp の、WebAssembly 用の bf16 の掛け算と差し替える。結果は、足す順番の違いによる丸めを除いて同じ。
// もとは 1 行と 1 列の内積を 1 つずつ計算していた。ここでは重みを 8 列ずつ並べ直して、4 行をまとめて計算する。
// 横に足し合わせる手間と、bf16 を f32 に広げ直す手間がなくなる。
template<int Rows>
inline void packed_tile(
    int32_t K, int32_t stride, const float* A, const float* W, const float* offset, float* C, int32_t N, bool add_to_c, int32_t width
) {
    v128_t lo[Rows], hi[Rows];
    for (int i = 0; i < Rows; ++i) { lo[i] = wasm_v128_load(offset); hi[i] = wasm_v128_load(offset + 4); }
    for (int32_t k = 0; k < K; ++k) {
        const v128_t w0 = wasm_v128_load(W + 8 * static_cast<size_t>(k));
        const v128_t w1 = wasm_v128_load(W + 8 * static_cast<size_t>(k) + 4);
        for (int i = 0; i < Rows; ++i) {
            const v128_t a = wasm_v128_load32_splat(A + static_cast<size_t>(i) * stride + k);
            lo[i] = wasm_f32x4_add(lo[i], wasm_f32x4_mul(a, w0));
            hi[i] = wasm_f32x4_add(hi[i], wasm_f32x4_mul(a, w1));
        }
    }
    for (int i = 0; i < Rows; ++i) {
        float out[8];
        wasm_v128_store(out, lo[i]);
        wasm_v128_store(out + 4, hi[i]);
        float* c = C + static_cast<size_t>(i) * N;
        for (int32_t j = 0; j < width; ++j) c[j] = add_to_c ? c[j] + out[j] : out[j];
    }
}

void gemm_nt_f32_bf16_impl(
    int32_t M, int32_t N, int32_t K,
    const float* A, const uint16_t* B, const float* bias, float* C, bool add_to_c
) {
    // 1 度に広げるのは、キャッシュに収まる分だけ
    constexpr int32_t depth = 256;
    alignas(16) static float W[8 * depth];
    for (int32_t n = 0; n < N; n += 8) {
        const int32_t width = std::min<int32_t>(8, N - n);
        for (int32_t from = 0; from < K || from == 0; from += depth) {
            const int32_t size = std::min<int32_t>(depth, K - from);
            for (int32_t j = 0; j < 8; ++j) {
                if (j >= width) { for (int32_t k = 0; k < size; ++k) W[8 * k + j] = 0.0f; continue; }
                const uint16_t* b = B + static_cast<size_t>(n + j) * K + from;
                for (int32_t k = 0; k < size; ++k) W[8 * k + j] = bf16_to_f32(b[k]);
            }
            // 足す数は、最初の 1 回だけ
            alignas(16) float offset[8] = {};
            if (from == 0 && bias) for (int32_t j = 0; j < width; ++j) offset[j] = bias[n + j];
            const bool add = add_to_c || from > 0;
            int32_t m = 0;
            for (; m + 4 <= M; m += 4) packed_tile<4>(size, K, A + static_cast<size_t>(m) * K + from, W, offset, C + static_cast<size_t>(m) * N + n, N, add, width);
            for (; m < M; ++m) packed_tile<1>(size, K, A + static_cast<size_t>(m) * K + from, W, offset, C + static_cast<size_t>(m) * N + n, N, add, width);
            if (K == 0) break;
        }
    }
}
