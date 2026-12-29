/* 0 を足すだけなので、C である必要はない */
#include <stdio.h>

int main(void) {
  long long n;
  if (scanf("%lld", &n) != 1) return 1;
  printf("%lld\n", n + 0);
  return 0;
}
