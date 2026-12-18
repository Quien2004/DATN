#include <SoftwareSerial.h>
#include <DHT.h>

#define SDS_RX D6      // nối với TX của SDS011
#define SDS_TX D5      // nối với RX của SDS011
#define DHTPIN D2      // chân DATA của DHT11 (đổi lại D4 nếu bạn đang cắm ở D4)
#define DHTTYPE DHT11

SoftwareSerial sdsSerial(SDS_RX, SDS_TX);
DHT dht(DHTPIN, DHTTYPE);

float pm25 = NAN;
float pm10 = NAN;

const unsigned long PRINT_INTERVAL = 2000;
unsigned long lastPrint = 0;

String num(float v, int d) { return isnan(v) ? "null" : String(v, d); }

// Đọc 1 khung 10 byte của SDS011:
// 0xAA 0xC0 PM2.5_L PM2.5_H PM10_L PM10_H ID1 ID2 CHECKSUM 0xAB
bool readSDS011() {
  static uint8_t buf[10];
  static uint8_t idx = 0;

  while (sdsSerial.available()) {
    uint8_t b = sdsSerial.read();

    if (idx == 0 && b != 0xAA) continue;
    buf[idx++] = b;

    if (idx == 10) {
      idx = 0;
      if (buf[1] == 0xC0 && buf[9] == 0xAB) {
        uint8_t sum = 0;
        for (uint8_t i = 2; i <= 7; i++) sum += buf[i];
        if (sum == buf[8]) {
          pm25 = (buf[2] | (buf[3] << 8)) / 10.0;
          pm10 = (buf[4] | (buf[5] << 8)) / 10.0;
          return true;
        }
      }
    }
  }
  return false;
}

void setup() {
  Serial.begin(115200);
  sdsSerial.begin(9600);
  dht.begin();
}

void loop() {
  readSDS011();

  if (millis() - lastPrint >= PRINT_INTERVAL) {
    lastPrint = millis();

    float temp = dht.readTemperature();
    float hum = dht.readHumidity();

    Serial.println("{\"pm25\":" + num(pm25, 1) + ",\"pm10\":" + num(pm10, 1) +
                   ",\"temp\":" + num(temp, 1) + ",\"hum\":" + num(hum, 0) + "}");
  }
}