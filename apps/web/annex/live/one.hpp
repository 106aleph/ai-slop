// この Emscripten の標準ライブラリには jthread がない。ブラウザーでは 1 人で描くので、その場でやるだけのもので足りる
#pragma once
#include <thread>
namespace std { struct jthread { template <class F> explicit jthread(F&& work) { work(); } }; }
