# 0 を足すためだけに、数十言語の処理系を入れる
FROM ubuntu:26.04

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    clojure default-jdk-headless elixir emacs-nox erlang-base fp-compiler fp-units-rtl g++ gcc gfortran \
    ghc gforth gnat gnucobol golang-go guile-3.0 kotlin ldc lua5.4 mlton nim ocaml-nox perl php-cli \
    pike8.0 r-base-core racket regina-rexx ruby rustc sbcl scala swi-prolog-nox tcl valac \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /relay
COPY . .
ENTRYPOINT ["bash", "run.sh"]
