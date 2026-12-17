#pragma once
#include <Arduino.h>

// Unique ID per ESP32 gate (1..3). ESP32-S3 always builds as master (0).
constexpr int kSda = 22, kScl = 21; // Gate INA219
#ifndef TIMING_GATE_ID
#define TIMING_GATE_ID 2
#endif
static_assert(TIMING_GATE_ID >= 1 && TIMING_GATE_ID <= 3, "Gate ID must be 1..3");
constexpr uint8_t GateId = TIMING_GATE_ID;
constexpr uint32_t LockoutMs = 350;
constexpr uint32_t InstallLockoutMs = 150;
constexpr uint32_t BlockUs = 1000;
constexpr uint32_t ClearUs = 5000;
constexpr uint32_t FlashMs = 250;
constexpr float PixelScale = 0.50f;
constexpr uint16_t BuzzerDuty = 80; // 10-bit PWM
constexpr int BuzzerPin = 33; // Signal input of a passive buzzer driver.
constexpr bool BuzzerActiveLow = false; // Set true for an active-low trigger input.
constexpr bool BuzzerEnabled = true; // Set false to isolate the buzzer during power diagnostics.

// Set these only for a separately wired addressable GRB 800 kHz strip.
constexpr int LeftPixelDataPin = 2;
constexpr int RightPixelDataPin = 4;
constexpr unsigned PixelsPerSide = 30;

// Provisional 3S Li-ion profile. Confirm a 12.6 V full-charge label.
// Set BatteryIs3S to false for any other chemistry until calibrated.
constexpr bool BatteryIs3S = true;
constexpr float CapacityAh = 3.6f;
constexpr float SeriesResistanceOhm = 0.0f; // Set from a measured load step.
constexpr bool MeasuresAllLoads = false; // Diagram routes LED power around INA219.
