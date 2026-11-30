#include <stdint.h>

/* ADC PA7 (ADC1_IN7) -> PWM PA10 (TIM1_CH3, AF1), STM32F401 BlackPill, HSI 16 MHz.
 * Duty PWM mengikuti hasil ADC: ARR = 4095 sehingga CCR3 = nilai ADC mentah.
 * f_PWM = 16 MHz / (PSC+1) / (ARR+1) = 16 000 000 / 1 / 4096 = 3906.25 Hz        */

/* ---- Clock ---- */
#define RCC_BASE      0x40023800UL
#define RCC_AHB1ENR   (RCC_BASE + 0x30UL)
#define RCC_APB2ENR   (RCC_BASE + 0x44UL)

/* ---- GPIOA ---- */
#define GPIOA_BASE    0x40020000UL
#define GPIOA_MODER   (GPIOA_BASE + 0x00UL)
#define GPIOA_AFRH    (GPIOA_BASE + 0x24UL)

/* ---- ADC1 ---- */
#define ADC1_BASE     0x40012000UL
#define ADC1_SR       (ADC1_BASE + 0x00UL)
#define ADC1_CR2      (ADC1_BASE + 0x08UL)
#define ADC1_SMPR2    (ADC1_BASE + 0x10UL)
#define ADC1_SQR1     (ADC1_BASE + 0x2CUL)
#define ADC1_SQR3     (ADC1_BASE + 0x34UL)
#define ADC1_DR       (ADC1_BASE + 0x4CUL)

/* ---- TIM1 ---- */
#define TIM1_BASE     0x40010000UL
#define TIM1_CR1      (TIM1_BASE + 0x00UL)
#define TIM1_EGR      (TIM1_BASE + 0x14UL)
#define TIM1_CCMR2    (TIM1_BASE + 0x1CUL)
#define TIM1_CCER     (TIM1_BASE + 0x20UL)
#define TIM1_PSC      (TIM1_BASE + 0x28UL)
#define TIM1_ARR      (TIM1_BASE + 0x2CUL)
#define TIM1_CCR3     (TIM1_BASE + 0x3CUL)
#define TIM1_BDTR     (TIM1_BASE + 0x44UL)

/* ---- Pin ---- */
#define ADC_PIN       7U     /* PA7  = ADC1_IN7 */
#define PWM_PIN       10U    /* PA10 = TIM1_CH3 */

/* Hasil ADC terakhir (0..4095), dipantau lewat STM32CubeMonitor */
volatile uint32_t adc_value;

int main(void) {
    volatile uint32_t *pAhb1enr = (volatile uint32_t*)RCC_AHB1ENR;
    volatile uint32_t *pApb2enr = (volatile uint32_t*)RCC_APB2ENR;
    volatile uint32_t *pModer   = (volatile uint32_t*)GPIOA_MODER;
    volatile uint32_t *pAfrh    = (volatile uint32_t*)GPIOA_AFRH;
    volatile uint32_t *pAdcSr   = (volatile uint32_t*)ADC1_SR;
    volatile uint32_t *pAdcCr2  = (volatile uint32_t*)ADC1_CR2;
    volatile uint32_t *pAdcSmpr2= (volatile uint32_t*)ADC1_SMPR2;
    volatile uint32_t *pAdcSqr1 = (volatile uint32_t*)ADC1_SQR1;
    volatile uint32_t *pAdcSqr3 = (volatile uint32_t*)ADC1_SQR3;
    volatile uint32_t *pAdcDr   = (volatile uint32_t*)ADC1_DR;
    volatile uint32_t *pTimCr1  = (volatile uint32_t*)TIM1_CR1;
    volatile uint32_t *pTimEgr  = (volatile uint32_t*)TIM1_EGR;
    volatile uint32_t *pTimCcmr2= (volatile uint32_t*)TIM1_CCMR2;
    volatile uint32_t *pTimCcer = (volatile uint32_t*)TIM1_CCER;
    volatile uint32_t *pTimPsc  = (volatile uint32_t*)TIM1_PSC;
    volatile uint32_t *pTimArr  = (volatile uint32_t*)TIM1_ARR;
    volatile uint32_t *pTimCcr3 = (volatile uint32_t*)TIM1_CCR3;
    volatile uint32_t *pTimBdtr = (volatile uint32_t*)TIM1_BDTR;

    /* 1. Clock: GPIOA (AHB1ENR bit 0), TIM1 (APB2ENR bit 0), ADC1 (APB2ENR bit 8) */
    *pAhb1enr |= (1U << 0);
    *pApb2enr |= (1U << 0) | (1U << 8);

    /* 2. PA7 analog: MODER7 = 11 (bit 15:14) */
    *pModer |=  (3U << (ADC_PIN * 2));
    /*    PA10 alternate function: MODER10 = 10 (bit 21:20) */
    *pModer &= ~(3U << (PWM_PIN * 2));
    *pModer |=  (2U << (PWM_PIN * 2));
    /*    PA10 pakai AF1 (TIM1): AFRH10 = 0001 (bit 11:8) */
    *pAfrh  &= ~(0xFU << ((PWM_PIN - 8) * 4));
    *pAfrh  |=  (1U   << ((PWM_PIN - 8) * 4));

    /* 3. ADC1: 1 konversi (SQR1 L = 0), channel 7 di urutan pertama (SQR3 SQ1 = 7),
     *    sample time channel 7 = 480 cycle (SMPR2 SMP7 = 111, bit 23:21), lalu ADON */
    *pAdcSqr1  &= ~(0xFU << 20);
    *pAdcSqr3   =  ADC_PIN;
    *pAdcSmpr2 |=  (7U << (ADC_PIN * 3));
    *pAdcCr2   |=  (1U << 0);                   /* ADON */

    /* 4. TIM1: PSC = 0, ARR = 4095 -> 16 MHz / 4096 = 3906.25 Hz */
    *pTimPsc   = 0;
    *pTimArr   = 4095;
    *pTimCcr3  = 0;
    /*    CH3 PWM mode 1: CC3S = 00 (output), OC3PE = 1 (bit 3), OC3M = 110 (bit 6:4) */
    *pTimCcmr2 &= ~(0xFFU);
    *pTimCcmr2 |=  (6U << 4) | (1U << 3);
    *pTimCcer  |=  (1U << 8);                   /* CC3E: output CH3 aktif, CC3P = 0 aktif-high */
    *pTimBdtr  |=  (1U << 15);                  /* MOE: wajib di TIM1 (advanced timer) */
    *pTimEgr    =  (1U << 0);                   /* UG: muat PSC/ARR/CCR3 ke register aktif */
    *pTimCr1   |=  (1U << 7) | (1U << 0);       /* ARPE, CEN: timer jalan */

    while (1) {
        *pAdcCr2 |= (1U << 30);                 /* SWSTART: mulai konversi */
        while (!(*pAdcSr & (1U << 1)));         /* tunggu EOC (SR bit 1) */
        uint32_t raw = *pAdcDr;                 /* baca DR (EOC otomatis clear) */
        adc_value = raw;                        /* untuk STM32CubeMonitor */
        *pTimCcr3 = raw;                        /* duty = raw / 4096 */
    }
}
