.syntax unified
.cpu cortex-m4
.fpu softvfp
.thumb

@ ADC PA7 (ADC1_IN7) -> PWM PA10 (TIM1_CH3, AF1), STM32F401 BlackPill, HSI 16 MHz.
@ ARR = 4095 sehingga CCR3 = nilai ADC mentah.
@ f_PWM = 16 MHz / (PSC+1) / (ARR+1) = 16 000 000 / 4096 = 3906.25 Hz

@ ---- Definisi Clock ----
.equ RCC_BASE,              0x40023800
.equ RCC_AHB1ENR,           (RCC_BASE + 0x30)
.equ RCC_APB2ENR,           (RCC_BASE + 0x44)
.equ RCC_AHB1ENR_GPIOAEN,   (1 << 0)
.equ RCC_APB2ENR_TIM1EN,    (1 << 0)
.equ RCC_APB2ENR_ADC1EN,    (1 << 8)

@ ---- GPIOA: PA7 analog, PA10 alternate function AF1 ----
.equ GPIOA_BASE,            0x40020000
.equ GPIOA_MODER,           (GPIOA_BASE + 0x00)
.equ GPIOA_AFRH,            (GPIOA_BASE + 0x24)
.equ GPIO_MODER_7_ANALOG,   (0b11 << 14)
.equ GPIO_MODER_10_MASK,    (0b11 << 20)
.equ GPIO_MODER_10_AF,      (0b10 << 20)
.equ GPIO_AFRH_10_MASK,     (0xF << 8)
.equ GPIO_AFRH_10_AF1,      (0x1 << 8)

@ ---- ADC1 ----
.equ ADC1_BASE,             0x40012000
.equ ADC1_SR,               (ADC1_BASE + 0x00)
.equ ADC1_CR2,              (ADC1_BASE + 0x08)
.equ ADC1_SMPR2,            (ADC1_BASE + 0x10)
.equ ADC1_SQR1,             (ADC1_BASE + 0x2C)
.equ ADC1_SQR3,             (ADC1_BASE + 0x34)
.equ ADC1_DR,               (ADC1_BASE + 0x4C)
.equ ADC_SR_EOC,            (1 << 1)
.equ ADC_CR2_ADON,          (1 << 0)
.equ ADC_CR2_SWSTART,       (1 << 30)
.equ ADC_SQR1_L_MASK,       (0xF << 20)
.equ ADC_SMPR2_SMP7_480,    (0b111 << 21)
.equ ADC_CHANNEL,           7

@ ---- TIM1 ----
.equ TIM1_BASE,             0x40010000
.equ TIM1_CR1,              (TIM1_BASE + 0x00)
.equ TIM1_EGR,              (TIM1_BASE + 0x14)
.equ TIM1_CCMR2,            (TIM1_BASE + 0x1C)
.equ TIM1_CCER,             (TIM1_BASE + 0x20)
.equ TIM1_PSC,              (TIM1_BASE + 0x28)
.equ TIM1_ARR,              (TIM1_BASE + 0x2C)
.equ TIM1_CCR3,             (TIM1_BASE + 0x3C)
.equ TIM1_BDTR,             (TIM1_BASE + 0x44)
.equ TIM_CCMR2_CH3_MASK,    0xFF                    @ CC3S, OC3FE, OC3PE, OC3M, OC3CE
.equ TIM_CCMR2_CH3_PWM1,    ((0b110 << 4) | (1 << 3)) @ OC3M = 110, OC3PE = 1
.equ TIM_CCER_CC3E,         (1 << 8)
.equ TIM_BDTR_MOE,          (1 << 15)
.equ TIM_EGR_UG,            (1 << 0)
.equ TIM_CR1_ARPE_CEN,      ((1 << 7) | (1 << 0))
.equ PWM_ARR,               4095

@ ---- Variabel global: hasil ADC terakhir, dipantau STM32CubeMonitor ----
.section .bss
.align 2
.global adc_value
.type adc_value, %object
adc_value:
    .space 4
.size adc_value, 4

.text
.global main
.thumb_func
main:
@ 1. Nyalakan clock GPIOA, TIM1 dan ADC1
    ldr r0, =RCC_AHB1ENR
    ldr r1, [r0]
    orr r1, r1, #RCC_AHB1ENR_GPIOAEN
    str r1, [r0]

    ldr r0, =RCC_APB2ENR
    ldr r1, [r0]
    ldr r2, =(RCC_APB2ENR_TIM1EN | RCC_APB2ENR_ADC1EN)
    orr r1, r1, r2
    str r1, [r0]

@ 2. PA7 analog (MODER7 = 11), PA10 alternate function (MODER10 = 10)
    ldr r0, =GPIOA_MODER
    ldr r1, [r0]
    orr r1, r1, #GPIO_MODER_7_ANALOG
    bic r1, r1, #GPIO_MODER_10_MASK
    orr r1, r1, #GPIO_MODER_10_AF
    str r1, [r0]

@    PA10 pakai AF1 = TIM1 (AFRH10 = 0001)
    ldr r0, =GPIOA_AFRH
    ldr r1, [r0]
    bic r1, r1, #GPIO_AFRH_10_MASK
    orr r1, r1, #GPIO_AFRH_10_AF1
    str r1, [r0]

@ 3. ADC1: 1 konversi, channel 7, sample time 480 cycle, ADON
    ldr r0, =ADC1_SQR1
    ldr r1, [r0]
    bic r1, r1, #ADC_SQR1_L_MASK
    str r1, [r0]

    ldr r0, =ADC1_SQR3
    mov r1, #ADC_CHANNEL
    str r1, [r0]

    ldr r0, =ADC1_SMPR2
    ldr r1, [r0]
    orr r1, r1, #ADC_SMPR2_SMP7_480
    str r1, [r0]

    ldr r0, =ADC1_CR2
    ldr r1, [r0]
    orr r1, r1, #ADC_CR2_ADON
    str r1, [r0]

@ 4. TIM1: PSC = 0, ARR = 4095, CCR3 = 0
    ldr r0, =TIM1_PSC
    mov r1, #0
    str r1, [r0]

    ldr r0, =TIM1_ARR
    ldr r1, =PWM_ARR
    str r1, [r0]

    ldr r0, =TIM1_CCR3
    mov r1, #0
    str r1, [r0]

@    CH3 PWM mode 1 (OC3M = 110) + preload (OC3PE)
    ldr r0, =TIM1_CCMR2
    ldr r1, [r0]
    bic r1, r1, #TIM_CCMR2_CH3_MASK
    orr r1, r1, #TIM_CCMR2_CH3_PWM1
    str r1, [r0]

@    CC3E: output CH3 aktif
    ldr r0, =TIM1_CCER
    ldr r1, [r0]
    orr r1, r1, #TIM_CCER_CC3E
    str r1, [r0]

@    MOE: wajib di TIM1 (advanced timer)
    ldr r0, =TIM1_BDTR
    ldr r1, [r0]
    orr r1, r1, #TIM_BDTR_MOE
    str r1, [r0]

@    UG: muat PSC/ARR/CCR3, lalu ARPE + CEN: timer jalan
    ldr r0, =TIM1_EGR
    mov r1, #TIM_EGR_UG
    str r1, [r0]

    ldr r0, =TIM1_CR1
    ldr r1, [r0]
    orr r1, r1, #TIM_CR1_ARPE_CEN
    str r1, [r0]

loop:
@ SWSTART: mulai konversi
    ldr r0, =ADC1_CR2
    ldr r1, [r0]
    orr r1, r1, #ADC_CR2_SWSTART
    str r1, [r0]

@ Tunggu EOC
    ldr r0, =ADC1_SR
tunggu_eoc:
    ldr r1, [r0]
    tst r1, #ADC_SR_EOC
    beq tunggu_eoc

@ Baca DR -> adc_value dan TIM1_CCR3
    ldr r0, =ADC1_DR
    ldr r1, [r0]
    ldr r0, =adc_value
    str r1, [r0]
    ldr r0, =TIM1_CCR3
    str r1, [r0]
    b   loop
