# 0 を足す命令を、CPU に直接 1 回だけ頼む（x86-64）
    .section .rodata
format: .string "%ld"
line:   .string "%ld\n"

    .text
    .globl main
main:
    subq $24, %rsp
    leaq format(%rip), %rdi
    leaq 8(%rsp), %rsi
    xorl %eax, %eax
    call scanf@PLT
    movq 8(%rsp), %rsi
    addq $0, %rsi
    leaq line(%rip), %rdi
    xorl %eax, %eax
    call printf@PLT
    xorl %eax, %eax
    addq $24, %rsp
    ret

    .section .note.GNU-stack,"",@progbits
