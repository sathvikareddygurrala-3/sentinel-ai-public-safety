import mqtt from 'mqtt';
import { get } from './db.js';
import { ingestTelemetry } from './sensors.js';

/**
 * Optional MQTT bridge for real ESP32 devices.
 * Enabled only when MQTT_URL is set. Topic format: sentinel/<deviceKey>/telemetry
 * Payload: JSON object with accelerometer, gyro, vibration, smoke_ppm, gas_ppm, temperature, latitude, longitude, panic.
 * Hardware data received here is stored with is_simulated = 0.
 */
export function startMqttBridge() {
  const url = process.env.MQTT_URL;
  if (!url) return null;
  const client = mqtt.connect(url, {
    username: process.env.MQTT_USERNAME || undefined,
    password: process.env.MQTT_PASSWORD || undefined,
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  });
  const topic = process.env.MQTT_TOPIC || 'sentinel/+/telemetry';
  client.on('connect', () => {
    client.subscribe(topic, (err) => {
      if (err) console.error('[mqtt] subscribe error:', err.message);
      else console.log(`[mqtt] connected and subscribed to ${topic}`);
    });
  });
  client.on('message', (incomingTopic, payloadBuffer) => {
    try {
      const parts = String(incomingTopic).split('/');
      const deviceKey = parts[1];
      const device = get('SELECT * FROM sensor_devices WHERE device_key = ?', deviceKey);
      if (!device) return;
      const payload = JSON.parse(payloadBuffer.toString('utf8'));
      const result = ingestTelemetry(device, payload, { simulated: false, createdBy: null });
      if (result.events.length) {
        console.log(`[mqtt] ${device.name}: ${result.events.length} alert signal(s) created.`);
      }
    } catch (err) {
      console.error('[mqtt] message error:', err.message);
    }
  });
  client.on('error', (err) => console.error('[mqtt] error:', err.message));
  return client;
}
