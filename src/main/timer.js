const { EventEmitter } = require('events');

const DEFAULT_FOCUS_MS = 60 * 60 * 1000;
const DEFAULT_BREAK_MS = 15 * 60 * 1000;

// 专注类别：开启专注会话时主动声明的意图分类，决定网页端呈现哪个状态场景。
// 它是声明而非观测，因此和专注会话同源、同样可信——网页端不检测前台窗口。
// 取值是与 WebTABreak 的契约，见其 docs/status-push-protocol.md。
const FOCUS_CATEGORIES = ['coding', 'writing', 'learning', 'exercise'];
const DEFAULT_FOCUS_CATEGORY = 'coding';

class TimerEngine extends EventEmitter {
  constructor() {
    super();
    this.state = 'idle';
    this.mode = 'countdown';
    this.focusDurationMs = DEFAULT_FOCUS_MS;
    this.breakDurationMs = DEFAULT_BREAK_MS;
    this.remainingMs = 0;
    this.deadlineAt = null;
    this.elapsedMs = 0;
    this.elapsedBaseMs = 0;
    this.runningSince = null;
    this.intervalId = null;
    this.taskName = '';
    this.focusCategory = DEFAULT_FOCUS_CATEGORY;
    this.startedAt = null;
  }

  getSnapshot() {
    return {
      state: this.state,
      mode: this.mode,
      remainingMs: this.remainingMs,
      elapsedMs: this.elapsedMs,
      focusDurationMs: this.focusDurationMs,
      breakDurationMs: this.breakDurationMs,
      taskName: this.taskName,
      focusCategory: this.focusCategory,
      startedAt: this.startedAt,
    };
  }

  setDurations({ focusDurationMs, breakDurationMs }) {
    if (this.state !== 'idle') return this.getSnapshot();
    if (this._isValidDuration(focusDurationMs)) this.focusDurationMs = focusDurationMs;
    if (this._isValidDuration(breakDurationMs)) this.breakDurationMs = breakDurationMs;
    this._emitChange();
    return this.getSnapshot();
  }

  startFocus(taskName, mode, focusCategory) {
    if (this.state !== 'idle' && this.state !== 'breaking' && this.state !== 'breakEnded') {
      return this.getSnapshot();
    }
    // 从休息接续下一轮时沿用上一轮的声明，与 taskName / mode 同一条规则。
    if (this.state === 'idle') {
      if (typeof taskName === 'string') this.taskName = taskName.trim();
      this.mode = mode === 'stopwatch' ? 'stopwatch' : 'countdown';
      this.focusCategory = FOCUS_CATEGORIES.includes(focusCategory)
        ? focusCategory
        : DEFAULT_FOCUS_CATEGORY;
    }
    this.startedAt = Date.now();
    if (this.mode === 'stopwatch') {
      this._startStopwatchSegment(0);
    } else {
      this._setState('focusing', this.focusDurationMs);
    }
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
    if (this.mode === 'stopwatch') {
      this._startStopwatchSegment(0);
    } else {
      this._setState('focusing', this.focusDurationMs);
    }
    return this.getSnapshot();
  }

  pauseFocus() {
    if (this.state !== 'focusing') return this.getSnapshot();
    this._clearInterval();
    if (this.mode === 'stopwatch') {
      this._refreshElapsed();
      this.runningSince = null;
    } else {
      this._refreshRemaining();
      this.deadlineAt = null;
    }
    this.state = 'paused';
    this._emitChange();
    return this.getSnapshot();
  }

  resumeFocus() {
    if (this.state !== 'paused') return this.getSnapshot();
    if (this.mode === 'stopwatch') {
      this._startStopwatchSegment(this.elapsedMs);
    } else {
      this._setState('focusing', this.remainingMs);
    }
    return this.getSnapshot();
  }

  completeFocus() {
    if (this.mode !== 'stopwatch') return this.getSnapshot();
    if (this.state !== 'focusing' && this.state !== 'paused') return this.getSnapshot();
    this._refreshElapsed();
    this._clearInterval();
    this.runningSince = null;
    this.state = 'focusEnded';
    this._emitChange();
    this.emit('focus-ended');
    return this.getSnapshot();
  }

  cancelFocus() {
    if (this.state !== 'focusing' && this.state !== 'paused') return this.getSnapshot();
    this._clearInterval();
    this.state = 'idle';
    this.remainingMs = 0;
    this.deadlineAt = null;
    this.elapsedMs = 0;
    this.runningSince = null;
    this.taskName = '';
    this.focusCategory = DEFAULT_FOCUS_CATEGORY;
    this.startedAt = null;
    this._emitChange();
    return this.getSnapshot();
  }

  _setState(state, remainingMs) {
    this._clearInterval();
    this.state = state;
    this.remainingMs = remainingMs;
    this.deadlineAt = Date.now() + remainingMs;
    this._emitChange();
    if (state === 'focusing' || state === 'breaking') {
      this.intervalId = setInterval(() => this._tick(), 1000);
    }
  }

  _startStopwatchSegment(baseMs) {
    this._clearInterval();
    this.state = 'focusing';
    this.remainingMs = 0;
    this.deadlineAt = null;
    this.elapsedBaseMs = baseMs;
    this.elapsedMs = baseMs;
    this.runningSince = Date.now();
    this._emitChange();
    this.intervalId = setInterval(() => this._tick(), 1000);
  }

  _tick() {
    if (this.mode === 'stopwatch') {
      this._refreshElapsed();
      this._emitChange();
      return;
    }
    this._refreshRemaining();
    if (this.remainingMs <= 0) {
      this.remainingMs = 0;
      this.deadlineAt = null;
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

  _refreshRemaining() {
    if (this.deadlineAt !== null) {
      this.remainingMs = Math.max(0, this.deadlineAt - Date.now());
    }
  }

  _refreshElapsed() {
    if (this.runningSince !== null) {
      this.elapsedMs = this.elapsedBaseMs + Math.max(0, Date.now() - this.runningSince);
    }
  }

  _isValidDuration(durationMs) {
    return Number.isFinite(durationMs) && durationMs > 0 && durationMs <= 12 * 60 * 60 * 1000;
  }

  _emitChange() {
    this.emit('change', this.getSnapshot());
  }
}

module.exports = {
  TimerEngine,
  DEFAULT_FOCUS_MS,
  DEFAULT_BREAK_MS,
  FOCUS_CATEGORIES,
  DEFAULT_FOCUS_CATEGORY,
};
