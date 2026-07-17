const { EventEmitter } = require('events');

const DEFAULT_FOCUS_MS = 60 * 60 * 1000;
const DEFAULT_BREAK_MS = 15 * 60 * 1000;

class TimerEngine extends EventEmitter {
  constructor() {
    super();
    this.state = 'idle';
    this.focusDurationMs = DEFAULT_FOCUS_MS;
    this.breakDurationMs = DEFAULT_BREAK_MS;
    this.remainingMs = 0;
    this.intervalId = null;
    this.taskName = '';
    this.startedAt = null;
  }

  getSnapshot() {
    return {
      state: this.state,
      remainingMs: this.remainingMs,
      focusDurationMs: this.focusDurationMs,
      breakDurationMs: this.breakDurationMs,
      taskName: this.taskName,
      startedAt: this.startedAt,
    };
  }

  setDurations({ focusDurationMs, breakDurationMs }) {
    if (this.state !== 'idle') return this.getSnapshot();
    if (focusDurationMs) this.focusDurationMs = focusDurationMs;
    if (breakDurationMs) this.breakDurationMs = breakDurationMs;
    this._emitChange();
    return this.getSnapshot();
  }

  startFocus(taskName) {
    if (this.state !== 'idle' && this.state !== 'breaking' && this.state !== 'breakEnded') {
      return this.getSnapshot();
    }
    if (this.state === 'idle' && typeof taskName === 'string') {
      this.taskName = taskName.trim();
    }
    this.startedAt = Date.now();
    this._setState('focusing', this.focusDurationMs);
    return this.getSnapshot();
  }

  startBreak() {
    if (this.state !== 'focusEnded') return this.getSnapshot();
    this._setState('breaking', this.breakDurationMs);
    return this.getSnapshot();
  }

  continueFocus() {
    if (this.state !== 'breaking' && this.state !== 'breakEnded') return this.getSnapshot();
    this.startedAt = Date.now();
    this._setState('focusing', this.focusDurationMs);
    return this.getSnapshot();
  }

  pauseFocus() {
    if (this.state !== 'focusing') return this.getSnapshot();
    this._clearInterval();
    this.state = 'paused';
    this._emitChange();
    return this.getSnapshot();
  }

  resumeFocus() {
    if (this.state !== 'paused') return this.getSnapshot();
    this._setState('focusing', this.remainingMs);
    return this.getSnapshot();
  }

  cancelFocus() {
    if (this.state !== 'focusing' && this.state !== 'paused') return this.getSnapshot();
    this._clearInterval();
    this.state = 'idle';
    this.remainingMs = 0;
    this.taskName = '';
    this.startedAt = null;
    this._emitChange();
    return this.getSnapshot();
  }

  _setState(state, remainingMs) {
    this._clearInterval();
    this.state = state;
    this.remainingMs = remainingMs;
    this._emitChange();
    if (state === 'focusing' || state === 'breaking') {
      this.intervalId = setInterval(() => this._tick(), 1000);
    }
  }

  _tick() {
    this.remainingMs -= 1000;
    if (this.remainingMs <= 0) {
      this.remainingMs = 0;
      this._clearInterval();
      if (this.state === 'focusing') {
        this.state = 'focusEnded';
        this._emitChange();
        this.emit('focus-ended');
      } else if (this.state === 'breaking') {
        this.state = 'breakEnded';
        this._emitChange();
        this.emit('break-ended');
      }
      return;
    }
    this._emitChange();
  }

  _clearInterval() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  _emitChange() {
    this.emit('change', this.getSnapshot());
  }
}

module.exports = { TimerEngine, DEFAULT_FOCUS_MS, DEFAULT_BREAK_MS };
