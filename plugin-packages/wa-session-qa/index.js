'use strict';

const DEFAULT_TIME_ZONE = 'Asia/Jakarta';
const DEFAULT_WINDOWS = [
  { name: 'Pagi', start: '04:00', end: '06:00' },
  { name: 'Sore', start: '18:00', end: '20:00' },
  { name: 'Malam', start: '22:00', end: '00:00' },
];

function parseClock(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new Error('Invalid time "' + String(value) + '"; expected HH:mm');
  }
  const parts = value.split(':').map(Number);
  return parts[0] * 60 + parts[1];
}

function normalizeWindows(raw) {
  const source = Array.isArray(raw) && raw.length ? raw : DEFAULT_WINDOWS;
  if (source.length > 12) throw new Error('At most 12 QA reminder windows are allowed');

  return source.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid window at index ' + index);
    const name = typeof item.name === 'string' && item.name.trim()
      ? item.name.trim().slice(0, 40)
      : 'Window ' + (index + 1);
    const start = typeof item.start === 'string' ? item.start : '';
    const end = typeof item.end === 'string' ? item.end : '';
    const startMinute = parseClock(start);
    const endMinute = parseClock(end);
    if (startMinute === endMinute) throw new Error('Window "' + name + '" cannot have identical start and end times');
    return { name, start, end, startMinute, endMinute };
  });
}

function readZonedClock(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    dayKey: values.year + '-' + values.month + '-' + values.day,
    minuteOfDay: Number(values.hour) * 60 + Number(values.minute),
    display: values.day + '/' + values.month + '/' + values.year + ' ' + values.hour + ':' + values.minute,
  };
}

function isInsideWindow(minuteOfDay, window) {
  if (window.endMinute > window.startMinute) {
    return minuteOfDay >= window.startMinute && minuteOfDay < window.endMinute;
  }
  return minuteOfDay >= window.startMinute || minuteOfDay < window.endMinute;
}

class WaSessionQaScheduler {
  constructor() {
    this.context = null;
    this.timer = null;
    this.enabled = false;
    this.activeWindowKey = null;
    this.lastError = null;
    this.timeZone = DEFAULT_TIME_ZONE;
    this.windows = DEFAULT_WINDOWS;
    this.pollIntervalSeconds = 30;
    this.lastClock = null;
  }

  onLoad(context) {
    this.context = context;
    context.logger.log('WA Session QA Scheduler loaded; no WhatsApp outbound capabilities are requested.');
  }

  async onEnable(context) {
    this.context = context;
    this.readConfig(context.config || {});
    this.enabled = true;
    this.poll();
    this.timer = setInterval(() => this.poll(), this.pollIntervalSeconds * 1000);
    if (this.timer && typeof this.timer.unref === 'function') this.timer.unref();
    context.logger.log('WA Session QA Scheduler enabled', {
      timeZone: this.timeZone,
      pollIntervalSeconds: this.pollIntervalSeconds,
      windows: this.windows.map(({ name, start, end }) => ({ name, start, end })),
      mode: 'internal-log-reminders-only',
    });
  }

  onDisable() {
    this.stop();
    if (this.context) this.context.logger.log('WA Session QA Scheduler disabled.');
  }

  onUnload() {
    this.stop();
    this.context = null;
  }

  stop() {
    this.enabled = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.activeWindowKey = null;
  }

  readConfig(config) {
    const requestedTimeZone = typeof config.timeZone === 'string' && config.timeZone.trim()
      ? config.timeZone.trim()
      : DEFAULT_TIME_ZONE;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: requestedTimeZone });
      this.timeZone = requestedTimeZone;
    } catch (error) {
      this.timeZone = DEFAULT_TIME_ZONE;
      this.context.logger.warn('Invalid time zone "' + requestedTimeZone + '"; falling back to ' + DEFAULT_TIME_ZONE + '.');
    }

    const interval = Number(config.pollIntervalSeconds);
    this.pollIntervalSeconds = Number.isFinite(interval)
      ? Math.max(10, Math.min(300, Math.floor(interval)))
      : 30;

    try {
      this.windows = normalizeWindows(config.windows);
    } catch (error) {
      this.windows = normalizeWindows(DEFAULT_WINDOWS);
      this.context.logger.warn('Invalid QA reminder windows; defaults were restored.', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  poll() {
    if (!this.enabled || !this.context) return;

    try {
      const clock = readZonedClock(new Date(), this.timeZone);
      const current = this.windows.find(window => isInsideWindow(clock.minuteOfDay, window)) || null;
      const nextKey = current ? clock.dayKey + ':' + current.name + ':' + current.start : null;

      if (nextKey !== this.activeWindowKey) {
        if (this.activeWindowKey && !current) {
          this.context.logger.log('QA reminder window ended. Check session status and API health manually.', {
            previousWindow: this.activeWindowKey,
            at: clock.display,
            timeZone: this.timeZone,
          });
        }
        if (current) {
          this.context.logger.log('QA reminder window started: ' + current.name + ' (' + current.start + '–' + current.end + ').', {
            at: clock.display,
            timeZone: this.timeZone,
            action: 'manual-session-and-api-check',
            automation: 'disabled',
          });
        }
        this.activeWindowKey = nextKey;
      }
      this.lastClock = clock;
      this.lastError = null;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.context.logger.error('WA Session QA Scheduler could not evaluate its schedule.', error);
    }
  }

  async healthCheck() {
    if (!this.enabled) {
      return { healthy: false, message: 'Scheduler is disabled.' };
    }

    let now;
    try {
      now = readZonedClock(new Date(), this.timeZone);
    } catch (error) {
      return { healthy: false, message: error instanceof Error ? error.message : String(error) };
    }

    const active = this.windows.find(window => isInsideWindow(now.minuteOfDay, window));
    const schedule = this.windows.map(window => window.name + ' ' + window.start + '-' + window.end).join('; ');
    return {
      healthy: !this.lastError,
      message: this.lastError || 'Enabled. ' + (active ? 'Current window: ' + active.name + '.' : 'No active window.') +
        ' Time: ' + now.display + ' (' + this.timeZone + '). Schedule: ' + schedule +
        '. Internal reminders only; no messages or calls are sent.',
    };
  }
}

module.exports = { default: WaSessionQaScheduler };
