@ Minimal startup for the emulator/offline build only (CubeIDE supplies its own).
@ Same as junpro-sismik unit1 verify/vectors.s, plus .data copy and .bss zeroing
@ because adc_pwm keeps adc_value in RAM.
.syntax unified
.cpu cortex-m4
.thumb
.section .isr_vector,"a",%progbits
.word 0x20010000
.word Reset_Handler
.text
.thumb_func
.global Reset_Handler
Reset_Handler:
    ldr r0, =_sdata
    ldr r1, =_edata
    ldr r2, =_sidata
1:  cmp r0, r1
    bhs 2f
    ldr r3, [r2], #4
    str r3, [r0], #4
    b 1b
2:  ldr r0, =_sbss
    ldr r1, =_ebss
    movs r2, #0
3:  cmp r0, r1
    bhs 4f
    str r2, [r0], #4
    b 3b
4:  bl main
    b .
