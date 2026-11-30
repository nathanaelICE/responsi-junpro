#!/bin/sh
# usage: sh build.sh   (from responsi-junpro/stm32) - builds adc_pwm.c and adc_pwm.s at -O0
# with the STM32CubeIDE 1.19 toolchain (same as junpro-sismik unit3), then runs the emulator test.
# Any compiler/assembler/linker warning fails the build.
cd "$(dirname "$0")" || exit 1
B="/c/ST/STM32CubeIDE_1.19.0/STM32CubeIDE/plugins/com.st.stm32cube.ide.mcu.externaltools.gnu-tools-for-stm32.13.3.rel1.win32_1.0.0.202411081344/tools/bin"
PY=../../junpro-sismik/unit2/.venv/Scripts/python.exe
V=verify
mkdir -p build
for src in adc_pwm.c adc_pwm.s; do
  name=$(echo "$src" | tr . _)            # adc_pwm_c / adc_pwm_s
  out=$("$B/arm-none-eabi-gcc" -mcpu=cortex-m4 -mthumb -O0 -g3 -Wall -Wextra -Werror \
        -Wa,--fatal-warnings -Wl,--fatal-warnings -ffreestanding -nostdlib \
        -T $V/f401.ld $V/vectors.s $src -o build/$name.elf 2>&1)
  rc=$?
  if [ $rc -ne 0 ] || [ -n "$out" ]; then echo "$out"; echo "BUILD FAIL $src"; exit 1; fi
  echo "BUILD OK   $src -> build/$name.elf (no warnings)"
  "$B/arm-none-eabi-objcopy" -O binary build/$name.elf build/$name.bin
  "$B/arm-none-eabi-objdump" -d build/$name.elf > build/$name.lst
  "$B/arm-none-eabi-nm" build/$name.elf > build/$name.sym
  "$B/arm-none-eabi-size" build/$name.elf | tail -1
done
"$PY" -I test/emu_test.py build
