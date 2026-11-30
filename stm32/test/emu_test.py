"""Emulate adc_pwm (C and asm builds) in unicorn with fake RCC/GPIOA/ADC1/TIM1 registers.
Modelled on junpro-sismik/unit3/code/emu_test.py.  usage: python -I emu_test.py <build dir>"""
import sys, struct
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_MEM_WRITE, UC_HOOK_MEM_READ
from unicorn.arm_const import UC_ARM_REG_SP, UC_ARM_REG_PC

BUILD = sys.argv[1]

RCC_AHB1ENR, RCC_APB2ENR = 0x40023830, 0x40023844
GPIOA_MODER, GPIOA_AFRH = 0x40020000, 0x40020024
ADC1 = 0x40012000
ADC_SR, ADC_CR2, ADC_SMPR2, ADC_SQR1, ADC_SQR3, ADC_DR = (ADC1 + o for o in (0x00, 0x08, 0x10, 0x2C, 0x34, 0x4C))
TIM1 = 0x40010000
TIM_CR1, TIM_EGR, TIM_CCMR2, TIM_CCER, TIM_PSC, TIM_ARR, TIM_CCR3, TIM_BDTR = (
    TIM1 + o for o in (0x00, 0x14, 0x1C, 0x20, 0x28, 0x2C, 0x3C, 0x44))
HCLK = 16_000_000   # HSI, no PLL, APB2 prescaler 1 -> TIM1 clock 16 MHz


def symbol(name, sym):
    for line in open(f"{BUILD}/{name}.sym"):
        addr, kind, s = line.split()
        if s == sym:
            return int(addr, 16), kind
    raise KeyError(sym)


class Board:
    def __init__(self, name):
        self.uc = uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        img = open(f"{BUILD}/{name}.bin", "rb").read()
        uc.mem_map(0x08000000, 0x40000); uc.mem_write(0x08000000, img)
        uc.mem_map(0x20000000, 0x20000)
        uc.mem_write(0x20000000, b"\xA5" * 0x10000)       # garbage RAM: startup must zero .bss
        uc.mem_map(0x40010000, 0x4000)                    # TIM1 .. ADC1 (APB2)
        uc.mem_map(0x40020000, 0x4000)                    # GPIOA .. RCC (AHB1)
        uc.mem_write(GPIOA_MODER, struct.pack("<I", 0xA8000000))  # GPIOA MODER reset (SWD pins AF)
        self.writes = []          # (addr, value) in program order
        self.adc = 0              # value the fake ADC converts to
        self.pending = False      # conversion started, EOC not yet consumed
        self.swstarts = 0
        self.swstart_without_adon = 0
        self.dr_reads = []
        self.ccr3 = []
        uc.hook_add(UC_HOOK_MEM_WRITE, self.on_write, begin=0x40010000, end=0x40023FFF)
        uc.hook_add(UC_HOOK_MEM_READ, self.on_read, begin=0x40010000, end=0x40023FFF)
        sp, rst = struct.unpack("<II", img[:8])
        uc.reg_write(UC_ARM_REG_SP, sp)
        self.pc = rst

    def on_write(self, uc, access, addr, size, value, _):
        self.writes.append((addr, value))
        if addr == ADC_CR2 and value & (1 << 30):
            self.swstarts += 1
            self.pending = True
            if not value & 1:
                self.swstart_without_adon += 1
        elif addr == TIM_CCR3:
            self.ccr3.append(value)

    def on_read(self, uc, access, addr, size, value, _):
        if addr == ADC_SR:
            uc.mem_write(addr, struct.pack("<I", (1 << 1) if self.pending else 0))   # EOC = bit 1
        elif addr == ADC_DR:
            uc.mem_write(addr, struct.pack("<I", self.adc))
            self.dr_reads.append(self.adc)
            self.pending = False                                                  # reading DR clears EOC

    def run(self, n):
        self.uc.emu_start(self.pc | 1, 0xFFFFFFFF, count=n)
        self.pc = self.uc.reg_read(UC_ARM_REG_PC)

    def run_until(self, cond, limit=20_000):
        for _ in range(limit):
            if cond(): return True
            self.run(1)
        return cond()

    def reg(self, a):
        return struct.unpack("<I", self.uc.mem_read(a, 4))[0]

    def first_write(self, pred):
        return next((i for i, (a, v) in enumerate(self.writes) if pred(a, v)), None)


ok = True
def check(cond, msg):
    global ok
    print(("PASS " if cond else "FAIL ") + msg); ok &= bool(cond)


for name in ("adc_pwm_c", "adc_pwm_s"):
    print(f"---- {name} ----")
    var, kind = symbol(name, "adc_value")
    check(0x20000000 <= var < 0x20010000 and kind in "Bb", f"{name}: adc_value in RAM .bss @ 0x{var:08X} (nm type {kind})")
    b = Board(name)

    # --- run the init until the first conversion is started ---
    check(b.run_until(lambda: b.swstarts >= 1), f"{name}: reaches SWSTART")
    check(b.reg(var) == 0, f"{name}: adc_value zeroed by startup before main writes it")
    check(b.reg(RCC_AHB1ENR) & 1, f"{name}: RCC AHB1ENR GPIOAEN (bit 0) set")
    check(b.reg(RCC_APB2ENR) & 0x101 == 0x101, f"{name}: RCC APB2ENR TIM1EN (bit 0) + ADC1EN (bit 8) set")
    m = b.reg(GPIOA_MODER)
    check(m == 0xA820C000, f"{name}: GPIOA MODER = 0x{m:08X} (PA7=11 analog, PA10=10 AF, SWD bits kept)")
    af = b.reg(GPIOA_AFRH)
    check(af == 0x00000100, f"{name}: GPIOA AFRH = 0x{af:08X} (AFRH10 = AF1)")
    check(b.reg(ADC_SQR1) & 0x00F00000 == 0, f"{name}: ADC SQR1 L = 0 (one conversion)")
    check(b.reg(ADC_SQR3) & 0x1F == 7, f"{name}: ADC SQR3 SQ1 = 7 (channel 7 = PA7)")
    check(b.reg(ADC_SMPR2) == 0x00E00000, f"{name}: ADC SMPR2 SMP7 = 111 (480 cycles)")
    check(b.swstart_without_adon == 0, f"{name}: ADON set in every CR2 write that has SWSTART")
    psc, arr = b.reg(TIM_PSC), b.reg(TIM_ARR)
    check(psc == 0 and arr == 4095, f"{name}: TIM1 PSC = {psc}, ARR = {arr}")
    f = HCLK / (psc + 1) / (arr + 1)
    check(f == 3906.25, f"{name}: f_PWM = 16 MHz/(PSC+1)/(ARR+1) = {f} Hz")
    check(b.reg(TIM_CCMR2) == 0x68, f"{name}: TIM1 CCMR2 = 0x{b.reg(TIM_CCMR2):02X} (OC3M=110 PWM1, OC3PE=1, CC3S=00)")
    check(b.reg(TIM_CCER) == 0x100, f"{name}: TIM1 CCER = 0x{b.reg(TIM_CCER):03X} (CC3E=1, CC3P=0)")
    check(b.reg(TIM_BDTR) == 0x8000, f"{name}: TIM1 BDTR MOE (bit 15) set")
    check((TIM_EGR, 1) in b.writes, f"{name}: TIM1 EGR UG written")
    check(b.reg(TIM_CR1) == 0x81, f"{name}: TIM1 CR1 = 0x{b.reg(TIM_CR1):02X} (ARPE, CEN)")

    # --- ordering: a peripheral's clock must be on before its registers are written ---
    i_ahb = b.first_write(lambda a, v: a == RCC_AHB1ENR and v & 1)
    i_apb = b.first_write(lambda a, v: a == RCC_APB2ENR and v & 0x101 == 0x101)
    i_gpio = b.first_write(lambda a, v: 0x40020000 <= a < 0x40020400)
    i_apb2periph = b.first_write(lambda a, v: 0x40010000 <= a < 0x40014000)
    check(None not in (i_ahb, i_gpio) and i_ahb < i_gpio, f"{name}: GPIOA clock enabled before first GPIOA write")
    check(None not in (i_apb, i_apb2periph) and i_apb < i_apb2periph, f"{name}: TIM1/ADC1 clocks enabled before first TIM1/ADC1 write")
    i_cen = b.first_write(lambda a, v: a == TIM_CR1 and v & 1)
    i_moe = b.first_write(lambda a, v: a == TIM_BDTR and v & 0x8000)
    i_ug = b.first_write(lambda a, v: a == TIM_EGR and v & 1)
    i_arr = b.first_write(lambda a, v: a == TIM_ARR)
    check(None not in (i_arr, i_ug, i_cen, i_moe) and i_arr < i_ug < i_cen and i_moe < i_cen,f"{name}: ARR -> UG -> CEN order, MOE before CEN")

    # --- feed ADC values, check CCR3 and the global follow ---
    for v in (2048, 0, 4095, 1234):
        b.adc = v
        n_dr = len(b.dr_reads)
        got_read = b.run_until(lambda: len(b.dr_reads) > n_dr and b.dr_reads[-1] == v)
        n_ccr = len(b.ccr3)
        got_write = got_read and b.run_until(lambda: len(b.ccr3) > n_ccr, limit=200)
        ccr, g = (b.ccr3[-1] if b.ccr3 else None), b.reg(var)
        check(got_write and ccr == v and g == v,
              f"{name}: ADC DR = {v:4d} -> TIM1 CCR3 = {ccr}, adc_value = {g}  (duty {v/4096:.2%})")
    n0 = b.swstarts
    b.run(2000)
    check(b.swstarts - n0 >= 10, f"{name}: keeps converting in the loop ({b.swstarts - n0} more SWSTARTs in 2000 instr)")

print("ALL PASS" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
