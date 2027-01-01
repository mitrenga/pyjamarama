const { AbstractAudioManager } = await import('../svision/js/audio/abstractAudioManager.js?ver='+window.srcVersion);
const { AudioWorkletHandler } = await import('../svision/js/audio/audioWorkletHandler.js?ver='+window.srcVersion);
const { AudioScriptProcessorHandler } = await import('../svision/js/audio/audioScriptProcessorHandler.js?ver='+window.srcVersion);
const { AudioSilentHandler } = await import('../svision/js/audio/audioSilentHandler.js?ver='+window.srcVersion);
const { AudioChipHandler } = await import('../svision/js/audio/audioChipHandler.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
const { TitleTune } = await import('./titleTune.js?ver='+window.srcVersion);
// begin code

/**
 * Audio manager of the C64 version. One slider, SOUNDS (R-024), kept in the
 * cookie the other versions of the game use too. ★ The original's sound is
 * the machine's chip, the SID 6581, and nothing else: the buses of the
 * sound are **the chip itself** (svision `audio/chip/sid.js` at the PAL
 * clock) in an AudioWorklet (`AudioChipHandler`, `ChipStream`, R-044) fed
 * with the original's register writes.
 *
 * **`game`** (C64-M6) is the game's own sound. ★ An effect of the original
 * is six or seven writes of one voice made by the main loop, and the chip
 * plays it on by itself. Every frame of the worker carries the writes made
 * since the last one (`sid`: `[cycle, register, byte]`, held against the
 * original by tools/c64/matchsound.mjs). ? What goes to the chip is **a
 * prepared sound** (the operator, 2026-12-26, as Three Weeks in Paradise):
 * {@link AudioManager#frameSound} makes the stream's writes of a frame's
 * effects once and keeps them under the effects' name, and
 * {@link AudioManager#hearFrame} mixes them into the chip's stream, placed
 * in cycles of the 6510 from the frame's place on the game's clock — the
 * effects play in three voices at once, a script of its own would cut the
 * others. ★ The game never writes the chip's volume: it plays into what
 * the title's tune left (`$0A6F`: volume 15), ? so the first frame of a
 * game is given those writes and every prepared sound starts with the
 * volume (a frame lost while the worklet starts must not leave the chip
 * mute).
 *
 * **`sounds`** is the original's title tune as its player `$0AB4` writes it
 * (titleTune.js), a frame of the chip's stream an interrupt — **prepared
 * scripts of the chip** (the operator, 2026-12-26, as Three Weeks in
 * Paradise), each made once and kept ({@link AudioManager#tuneScript}):
 *
 * - `titleTune`: ★ a round of the tune (1 760 interrupts, 29.3 s), played
 *   over and over on the title and through the demo (mainModel.js,
 *   gameModel.js in its demo mode; the operator, 2026-12-14) and once at
 *   the end of LOAD TAPE. ★ Every round writes the same but for a few
 *   cycles in its first interrupt. ★ In the original the tune plays on
 *   from the title through the demo and the title after it: a model that
 *   hands the tune over ({@link AudioManager#carryTune}) leaves the bus
 *   open and the model after it ({@link AudioManager#takeTune}) starts
 *   nothing — the chip's worklet plays on by itself
 * - `volumeSample`, the sample of the SOUNDS dialog: the tune's beginning
 *
 * **Any other bus** is svision's pulse handlers: prepared lists of pulses,
 * the shape a tape has — `{fragments, pulses, volume, events}`. ★ The C64
 * tape loads in silence (the loader turns the screen off and nothing is
 * heard), so nothing plays there now; the tape model may hand over a
 * **sound source** while it runs (`soundSource`), a function `(sound,
 * sampleRate, level, options)` that returns the pulse data of a sound of
 * that name or false. {@link AudioManager.pulse} turns cycles of the 6510
 * into samples for it.
 *
 * ? The remake's menu is silent (R-024): the original's title tune plays
 * on the original's title (START GAME, the end of LOAD TAPE), not there.
 */
export class AudioManager extends AbstractAudioManager {

  /**
   * ★ The bus of the game's sound: the 6581 at 985 248 Hz, and the unit a
   * write is placed by is **a cycle of the 6510** — the stream's "frame" is
   * a millisecond of the game's clock, so a screen may stay for any time.
   * The writes are placed 70 ms ahead of the audio thread; a frame that
   * comes more than half a second early or at all late re-anchors the
   * stream (svision `ChipStream`). `gain` 3 brings the chip's own scale up
   * to the loudness of the sibling remakes at the same slider (as r-type).
   */
  static get GAME_OPTIONS() {
    return {chip: 'SID', chipSource: 'audio/chip/sid.js', clock: ScreenLayout.CLOCK,
            rate: 1000, lines: ScreenLayout.CLOCK/1000, latency: 0.07, maxLead: 0.5, gain: 3};
  } // GAME_OPTIONS

  /**
   * The bus of the title's tune and of the SOUNDS sample: the same chip, a
   * frame an interrupt of the tune's player.
   * @param {number} period - Cycles between two interrupts.
   */
  static sampleOptions(period) {
    return {chip: 'SID', chipSource: 'audio/chip/sid.js', clock: ScreenLayout.CLOCK,
            rate: ScreenLayout.CLOCK/period, lines: period, latency: 0.06, maxLead: 0.25, gain: 3};
  } // sampleOptions

  /**
   * how many interrupts of the title tune the SOUNDS dialog plays: the bar
   * the tune opens with (160) and the first phrase of its melody, 5.7 s
   */
  static get SAMPLE_INTERRUPTS() { return 340; }
  /** the interrupt's period without data/c64/sound.json: the KERNAL's timer */
  static get PERIOD() { return 16422; }
  /** ★ the tune's length in interrupts: after them the player is where it started (29.3 s) */
  static get TUNE_INTERRUPTS() { return 1760; }

  constructor(app) {
    super(app);
    this.id = 'AudioManager';
    // the one slider, out of its cookie (the volume dialog writes it); 5 the
    // first time
    this.volume = {};
    this.volume.sounds = Math.min(10, Math.max(0, Math.round(Number(Tool.readCookie('audioBusSoundsLevel', 5)))));
    // who knows the sounds this manager does not: the tape loading while it
    // runs (see the class comment), otherwise null
    this.soundSource = null;
    // the title tune (titleTune.js), built when data/c64/sound.json is there
    this.titleTune = null;
    // a game's first frame has not been heard yet
    this.fresh = true;
    // the prepared scripts of the bus `sounds` by name: {script, ms}
    this.scripts = {};
    // the prepared sounds of the game by the name of a frame's effects (frameSound)
    this.effects = {};
    // the model that comes next takes the tune over (carryTune)
    this.tuneCarried = false;
  } // constructor

  /**
   * The model that comes next goes on with the tune (the title → the demo
   * → the title): the model that says so leaves the bus `sounds` open.
   */
  carryTune() {
    this.tuneCarried = true;
  } // carryTune

  /**
   * A model takes over the tune the model before it has left playing.
   * @returns {boolean} True when the tune plays on: nothing is to be started.
   */
  takeTune() {
    var carried = this.tuneCarried && ('sounds' in this.buses);
    this.tuneCarried = false;
    return carried;
  } // takeTune

  /**
   * A sound of the bus `sounds` as a script of the chip, made once:
   * `titleTune` (★ a round of the title's tune — the chip set by `$0A6F`
   * and the 1 760 interrupts of the player `$0AB4`) and `volumeSample`
   * (its beginning, then the volume down).
   * @param {string} sound - The name.
   * @returns {Object|boolean} `{script, ms}`, or false without data/c64/sound.json.
   */
  tuneScript(sound) {
    if (!(sound in this.scripts)) {
      var tune = this.getTitleTune();
      if (!tune) {
        return false;
      }
      var frames;
      if (sound == 'titleTune') {
        frames = tune.script(AudioManager.TUNE_INTERRUPTS, false);
        // ★ `$0A6F` goes with the first interrupt, so that a round is 1 760
        // frames: a script starts on a cleared chip, so only what the
        // routine sets is left of it — and a round later the chip has
        // those very bytes, the script played again changes nothing
        var start = frames.shift().filter((write) => write[2] !== 0).map((write) => [0, write[1], write[2]]);
        frames[0] = start.concat(frames[0]);
      } else {
        frames = tune.script(AudioManager.SAMPLE_INTERRUPTS, true);
      }
      this.scripts[sound] = {script: frames, ms: frames.length*tune.period*1000/ScreenLayout.CLOCK};
    }
    return this.scripts[sound];
  } // tuneScript

  /**
   * How long a script of the bus `sounds` plays.
   * @param {string} sound - `titleTune` or `volumeSample`.
   * @returns {number} Milliseconds, 0 without the data.
   */
  tuneMs(sound) {
    var script = this.tuneScript(sound);
    return script ? script.ms : 0;
  } // tuneMs

  /** a new game: its first frame sets the chip as the title leaves it */
  resetGame() {
    this.fresh = true;
  } // resetGame

  /**
   * ? The effects of a frame of the worker, prepared: the writes the chip's
   * stream is given for them — the volume first (? again with every sound,
   * should the first frame have been lost), then the original's writes
   * with their cycles from the frame's start. Made once and kept under
   * the effects' name: every effect is its registers and bytes in hex, the
   * effects of a frame joined by `+`. ★ An effect of the original starts
   * by taking its voice's gate down (the control register written with
   * nought) and is the same bytes every time.
   * @param {Array} sid - `[cycle, register, byte]` a write.
   * @returns {Object} `{name, writes}`.
   */
  frameSound(sid) {
    var hex = function(byte) {
      return ('0'+byte.toString(16).toUpperCase()).slice(-2);
    };
    var name = '';
    for (var i = 0; i < sid.length; i++) {
      var first = sid[i][2] === 0 && (sid[i][1] === 0x04 || sid[i][1] === 0x0B || sid[i][1] === 0x12);
      name += (first && i > 0 ? '+' : '')+hex(sid[i][1])+hex(sid[i][2]);
    }
    if (!(name in this.effects)) {
      this.effects[name] = {name: name, writes: [[0, 0x18, 0x0F]].concat(sid.map((write) => [write[0], write[1], write[2]]))};
    }
    return this.effects[name];
  } // frameSound

  /**
   * ★ The sound of a frame of the worker (C64-M6): the original's writes
   * to the SID (`sid`: `[cycle, register, byte]` from the frame's start) —
   * ? the prepared sound of its effects ({@link AudioManager#frameSound})
   * mixed into the chip's stream at the frame's place on the game's clock
   * (`clock`, in ms). ★ The effects play in the chip's three voices at
   * once, so a prepared sound is not a script of its own: a script would
   * clear the chip and cut the other voices.
   * @param {Object} data - The `frame` message.
   */
  hearFrame(data) {
    var sid = data.sid || [];
    if (!this.fresh && !sid.length) {
      return;
    }
    var writes = sid.length ? this.frameSound(sid).writes : [];
    if (this.fresh) {
      // ★ `$0A6F`: what the chip is when the title is over (the volume is in it)
      this.fresh = false;
      var start = TitleTune.start().writes;
      var first = [];
      for (var i = 0; i < start.length; i += 3) {
        first.push([0, start[i+1], start[i+2]]);
      }
      writes = first.concat(writes.slice(1));
    }
    this.writeChip('game', {frame: data.clock, writes: writes});
  } // hearFrame

  /**
   * The title tune out of data/c64/sound.json, once the file has arrived.
   * @returns {TitleTune|null}
   */
  getTitleTune() {
    if (this.titleTune === null) {
      // not kept while there is none: the next model may have it from the
      // server (R-062)
      var model = this.app.model;
      var sound = model && model.loadDataFile ? model.loadDataFile('c64/sound') : Tool.loadDataFile('c64/sound');
      this.titleTune = sound && sound.tune ? new TitleTune(sound.tune) : null;
    }
    return this.titleTune;
  } // getTitleTune

  /**
   * A duration in cycles of the 6510 (PAL, 985 248 Hz) as a pulse length in
   * samples.
   * @param {number} sampleRate - The audio context sample rate.
   * @param {number} cycles - Duration in cycles.
   * @returns {number} The pulse length in samples.
   */
  static pulse(sampleRate, cycles) {
    return Math.ceil(sampleRate*cycles/ScreenLayout.CLOCK);
  } // pulse

  /**
   * How long pulse data play, in ms, **as they sound**: the pulse lengths
   * rounded to whole samples play longer than the tape's own time, and a
   * fallback timer has to count with that.
   * @param {Object} audioData - svision pulse data.
   * @param {number} sampleRate - The audio context sample rate.
   * @returns {number} Milliseconds.
   */
  static duration(audioData, sampleRate) {
    var samples = 0;
    for (var i = 0; i < audioData.pulses.length; i++) {
      samples += audioData.fragments[audioData.pulses[i]];
    }
    return Math.round(samples*1000/sampleRate);
  } // duration

  /**
   * How long a sound of the sound source plays, in ms; see
   * {@link AudioManager.duration}.
   * @param {string} sound - The name of the sound.
   * @returns {number} Milliseconds, 0 when nobody knows the sound.
   */
  soundMs(sound) {
    var sampleRate = this.getSampleRate();
    var audioData = this.soundSource ? this.soundSource(sound, sampleRate, 1, false) : false;
    return audioData ? AudioManager.duration(audioData, sampleRate) : 0;
  } // soundMs

  createAudioHandler(bus, options) {
    var audioHandler = false;
    var volume = this.volumeLevel(this.volume.sounds);

    if (options.audioSilentHandler != 'disable' && volume == 0.0) {
      return new AudioSilentHandler(this.app);
    }

    if (this.unsupportedAudioBus == false) {
      this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioHandler', false);
    }

    if (bus == 'game' || bus == 'sounds') {
      // the chip in a worklet: no fallback, a browser without AudioWorklet
      // plays the game silent
      // ★ the chip that did not come up (its files, its worklet) is silent
      // for this session only: it says nothing about AudioWorklet, so it is
      // not what the other buses go by, and no cookie remembers it
      if (this.unsupportedAudioBus == 'AudioChipHandler') {
        this.chipFailed = true;
        this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioHandler', false);
      }
      if (this.chipFailed || this.unsupportedAudioBus !== false) {
        return new AudioSilentHandler(this.app);
      }
      var tune = bus == 'sounds' ? this.getTitleTune() : null;
      Object.assign(options, bus == 'game' ? AudioManager.GAME_OPTIONS
                                           : AudioManager.sampleOptions(tune ? tune.period : AudioManager.PERIOD));
      var chipHandler = new AudioChipHandler(this.app);
      chipHandler.setBusVolume(volume);
      return chipHandler;
    }

    switch (this.unsupportedAudioBus) {
      case false:
        audioHandler = new AudioWorkletHandler(this.app);
        break;
      case 'AudioWorkletHandler':
        Tool.writeCookie('unsupportedAudioHandler', 'AudioWorkletHandler');
        audioHandler = new AudioScriptProcessorHandler(this.app);
        break;
      default:
        Tool.writeCookie('unsupportedAudioHandler', 'AudioScriptProcessorHandler');
        audioHandler = new AudioSilentHandler(this.app);
        break;
    }

    if (bus in this.restartSounds) {
      this.app.model.sendEvent(1, {id: 'playSound', bus: bus, sound: this.restartSounds[bus].sound, options: this.restartSounds[bus].options});
    }

    return audioHandler;
  } // createAudioHandler

  audioData(bus, sound, options) {
    var data = super.audioData(bus, sound, options);
    if (data !== false) {
      return data;
    }

    if (bus == 'sounds' && sound == 'titleTune') {
      return this.tuneScript(sound);
    }
    if (bus == 'sounds' && sound == 'volumeSample') {
      return this.volumeSample();
    }
    if (this.soundSource) {
      return this.soundSource(sound, this.getSampleRate(), this.volumeLevel(this.volume.sounds), options);
    }
    return false;
  } // audioData

  /**
   * The sample of the SOUNDS dialog: ★ the beginning of the original's
   * title tune — the chip set by `$0A6F` and the first `SAMPLE_INTERRUPTS`
   * interrupts of the player `$0AB4` (titleTune.js), then the volume down.
   * Without data/c64/sound.json a plain note of the chip for a second.
   * @returns {Object} A script of the chip: `{script: [[[cycle, register, value], …], …]}`.
   */
  volumeSample() {
    var script = this.tuneScript('volumeSample');
    if (script) {
      return script;
    }
    var frames = [];
    for (var f = 0; f < 60; f++) {
      frames.push([]);
    }
    // voice 1: a sawtooth at about 440 Hz, no attack, full sustain
    frames[0].push([0, 0x18, 0x0F], [0, 0x05, 0x00], [0, 0x06, 0xF0], [0, 0x00, 0x45], [0, 0x01, 0x1D], [0, 0x04, 0x21]);
    frames[48].push([0, 0x04, 0x20]);
    frames.push([[0, 0x04, 0x00], [0, 0x18, 0x00]]);
    return {script: frames};
  } // volumeSample

  /**
   * A slider moved while its bus is open (the volume dialog): the bus gets
   * the level again.
   * @param {string} bus - The bus whose level may have changed.
   */
  refreshVolume(bus) {
    var handler = this.buses[bus];
    if (handler && typeof handler.setBusVolume === 'function') {
      handler.setBusVolume(this.volumeLevel(this.volume.sounds));
    }
  } // refreshVolume

  volumeLevel(volume) {
    var levels = [0, 0.005, 0.01, 0.02, 0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.29];
    return levels[volume];
  } // volumeLevel

} // AudioManager
