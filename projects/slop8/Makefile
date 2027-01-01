CC ?= cc
CFLAGS ?= -O2 -g
CFLAGS += -std=c11 -Wall -Wextra -Wshadow -Wconversion -D_DEFAULT_SOURCE
CORE = build/asm.o build/cpu.o build/disasm.o

slop8: build/main.o build/tty.o $(CORE)
	$(CC) $(CFLAGS) -o $@ $^

test: build/test.o $(CORE)
	$(CC) $(CFLAGS) -o build/test $^
	./build/test

build/%.o: src/%.c src/slop8.h
	@mkdir -p build
	$(CC) $(CFLAGS) -c -o $@ $<

clean:
	rm -rf build slop8

.PHONY: test clean
