CC ?= cc
CFLAGS ?= -O2 -g
CFLAGS += -std=c11 -Wall -Wextra -Wshadow -Wconversion -D_POSIX_C_SOURCE=200809L
OBJECTS = build/mml.o build/synth.o build/wav.o build/midi.o

slopsynth: build/main.o $(OBJECTS)
	$(CC) $(CFLAGS) -o $@ $^ -lm

test: build/test.o $(OBJECTS)
	$(CC) $(CFLAGS) -o build/test $^ -lm
	./build/test

build/%.o: src/%.c src/synth.h
	@mkdir -p build
	$(CC) $(CFLAGS) -c -o $@ $<

clean:
	rm -rf build slopsynth

.PHONY: test clean
