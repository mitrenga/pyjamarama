const { AbstractAudioManager } = await import('../svision/js/audio/abstractAudioManager.js?ver='+window.srcVersion);
const { AudioWorkletHandler } = await import('../svision/js/audio/audioWorkletHandler.js?ver='+window.srcVersion);
const { AudioScriptProcessorHandler } = await import('../svision/js/audio/audioScriptProcessorHandler.js?ver='+window.srcVersion);
const { AudioSilentHandler } = await import('../svision/js/audio/audioSilentHandler.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
const { ZXMachineSounds } = await import('../svision/js/platform/canvas2D/zx/zxMachineSounds.js?ver='+window.srcVersion);
const { TapeSounds } = await import('./tapeSounds.js?ver='+window.srcVersion);
const { TitleTune } = await import('./titleTune.js?ver='+window.srcVersion);
// begin code

/**
 * Audio manager of the ZX version. ★ The original has a one-bit beeper on
 * bit 4 of port `$FE` and nothing else, so there is one slider (R-024) —
 * and two buses, by how the sound comes about:
 *
 * **The game's own sound** (M6). ★ The original makes it in loops inside
 * its passes (the effects `$AFB5`, the noise `$AFE2`), and the converted
 * routines of the worker give every write of port `$FE` those loops make
 * (held write by write against the original by tools/matchsound.mjs).
 * ? What is heard is **a prepared sound** (the operator, 2026-12-26, as
 * Three Weeks in Paradise): a frame of the worker names the sounds its
 * screen has made (`sounds`) and {@link AudioManager#frameSound} makes of
 * their writes one list of pulses — once: it is kept in the bus's cache
 * (`audioDataCache`) under the names, and every later frame with the same
 * sounds only starts it. The model plays it on the bus `sounds`.
 *
 * **`sounds`** is svision's pulse handlers: prepared lists of pulses. It
 * plays the tape (LOAD TAPE), the ROM's key click and the sample of the
 * SOUNDS dialog — the first phrase of the original's title tune
 * (titleTune.js).
 *
 * The tape is the four blocks as data/zx/tape.json times them
 * (tools/mktape.py) —
 *
 * - `tapeBlock<n>`: a block **with its bytes** (tapeSounds.js) — the header
 *   of the BASIC and the turbo block of the loading picture, whose
 *   `tapeByte` events put the picture into the video memory
 *   (tapeLoadingModel.js)
 * - `tapePilot<n>` and `tapeNoise<n>`: the pilot tone and data of no
 *   content for the BASIC and the program, which the remake does not carry
 *
 * The remake's menu is silent (R-024). ★ The original's title tune plays
 * where the original plays it: on its title screen, which START GAME
 * shows before the game (mainModel.js; the operator, 2026-12-14) — the
 * whole tune as one list of pulses on the bus `sounds` (`titleTune`), made
 * once and kept in the bus's cache.
 */
export class AudioManager extends AbstractAudioManager {

  /**
   * ? **The steps louder than the original's** (the operator, 2026-12-14).
   * ★ The sound of a step is 17 pulses of some 19 kHz within 0.95 ms: the
   * tone is not heard, what is heard is a tap as high as the pulses' duty
   * cycle — 38 % of the speaker's swing, where the other effects have all
   * of it. ? Here the speaker **stays on over a gap shorter than this many
   * T states** (a period over 17 kHz), so such a burst is one whole pulse:
   * the tap of a step is 2.6 times as high. Only what is played changes;
   * the writes the worker sends are the original's (tools/matchsound.mjs).
   * 0 plays them as they are.
   */
  static get BRIDGE_T() { return 130; }

  /**
   * The writes with the gaps shorter than `gap` closed: an off followed by
   * an on within it is left out, both of them.
   * @param {number[]} beeper - `[t, byte, …]`.
   * @param {number} gap - T states; 0 for none.
   * @returns {number[]} `[t, byte, …]`.
   */
  static bridge(beeper, gap) {
    var out = [];
    for (var i = 0; i < beeper.length; i += 2) {
      var n = out.length;
      if (gap > 0 && (beeper[i+1] & 0x10) && n >= 4 && !(out[n-1] & 0x10) && (out[n-3] & 0x10) && beeper[i]-out[n-2] < gap) {
        // the speaker was on, went off for a moment and comes on again
        out.length = n-2;
        continue;
      }
      out.push(beeper[i], beeper[i+1]);
    }
    return out;
  } // bridge

  /** how many notes of the title tune the SOUNDS dialog plays: its first phrase, up to the rest */
  static get SAMPLE_NOTES() { return 11; }

  constructor(app) {
    super(app);
    this.id = 'AudioManager';
    // the one slider, out of its cookie (the volume dialog writes it); 5 the
    // first time
    this.volume = {};
    this.volume.sounds = Math.min(10, Math.max(0, Math.round(Number(Tool.readCookie('audioBusSoundsLevel', 5)))));
    // data/tape.json and the bytes of the block `s`, handed over by the tape
    // loading (they may have come from the server rather than from
    // localStorage)
    this.tapeData = null;
    this.tapeScreen = null;
    // the title tune (titleTune.js), built when data/zx/sound.json is there
    this.titleTune = null;
    // the writes of the whole tune (TitleTune#tune), made once
    this.tuneRun = null;
  } // constructor

  /**
   * The name of a sound of a frame (`sounds` of the worker's frame): the
   * three words an effect `$AFB5` was called with, or `noise` and where
   * its pointer stood (`$AFE2`).
   * @param {Array} sound - `[bc, de, hl]`, or `['noise', pointer]`.
   * @returns {string}
   */
  static soundName(sound) {
    var hex = function(word) {
      return ('000'+word.toString(16).toUpperCase()).slice(-4);
    };
    return sound[0] === 'noise' ? 'noise'+hex(sound[1]) : 'fx'+hex(sound[0])+hex(sound[1])+hex(sound[2]);
  } // soundName

  /**
   * ? The sounds of a frame of the worker (M6), one after another, as one
   * prepared sound of a bus: `game:` and their names joined by `+`. The
   * first frame with those sounds has the pulses made of its writes of
   * port `$FE` (`beeper`: `t, byte` a write, in T from the frame's start;
   * `beeperT`) and kept in the bus's cache; any later one finds them
   * there. ★ An effect is its three words and nothing else; the noise
   * reads the program's bytes at its pointer — ? the game's state among
   * them, so a noise heard again is the one its pointer made first.
   * @param {string} bus - The bus that will play it (open).
   * @param {Object} data - The `frame` message.
   * @returns {string|boolean} The sound to play, or false with nothing to play.
   */
  frameSound(bus, data) {
    var sounds = data.sounds;
    var cache = this.audioDataCache[bus];
    if (!sounds || !sounds.length || !cache) {
      return false;
    }
    var name = 'game:'+sounds.map(AudioManager.soundName).join('+');
    if (!(name in cache)) {
      if (!data.beeper || !data.beeper.length) {
        return false;
      }
      // ? the taps of the steps louder than the original's (BRIDGE_T)
      var run = {writes: AudioManager.bridge(data.beeper, AudioManager.BRIDGE_T), length: data.beeperT};
      cache[name] = TitleTune.audioData(run, this.getSampleRate(), this.volumeLevel(this.volume.sounds));
    }
    return cache[name] ? name : false;
  } // frameSound

  /**
   * The title tune out of data/zx/sound.json, once the file has arrived.
   * @returns {TitleTune|null}
   */
  getTitleTune() {
    if (this.titleTune === null) {
      // not kept while there is none: the next model may have it from the
      // server (R-062)
      var sound = this.loadDataFile('zx/sound');
      this.titleTune = sound && sound.tune ? new TitleTune(sound.tune) : null;
    }
    return this.titleTune;
  } // getTitleTune

  /**
   * Reads a data file delivered with appData; see {@link Tool.loadDataFile}.
   * @param {string} key - The data file name without its extension.
   * @returns {Object|null} The parsed content, or null.
   */
  loadDataFile(key) {
    // through the model: a file its loadDataFiles() had to get from the
    // server is there, not in localStorage (R-062)
    var model = this.app.model;
    return model && model.loadDataFile ? model.loadDataFile(key) : Tool.loadDataFile(key);
  } // loadDataFile

  /**
   * A block of the tape as the tape loading handed it over.
   * @param {number} number - The block, 1-6 in the order of the tape.
   * @returns {Object|null}
   */
  tapeBlock(number) {
    var tape = this.tapeData || this.loadDataFile('zx/tape');
    return tape && tape.blocks && tape.blocks[number-1] ? tape.blocks[number-1] : null;
  } // tapeBlock

  /**
   * The bytes of a block as they go on the tape (flag and checksum
   * included), for the blocks the remake has them of.
   * @param {Object} block - The block of data/tape.json.
   * @returns {Uint8Array|string|null} The bytes, or null.
   */
  tapeBlockBytes(block) {
    if (block.bytes) {
      return block.bytes;                 // a header, in hex
    }
    if (block.block == AudioManager.SCREEN_BLOCK) {
      if (!this.tapeScreen) {
        var loading = this.loadDataFile('zx/loading');
        this.tapeScreen = loading ? TapeSounds.base64(loading.screen) : null;
      }
      return this.tapeScreen;
    }
    return null;
  } // tapeBlockBytes

  /**
   * One block of the tape as it sounds, with its events (TapeSounds.block).
   * @returns {Object|false} svision pulse data, or false without the bytes.
   */
  tapeBlockSound(sampleRate, level, number) {
    var block = this.tapeBlock(number);
    var bytes = block ? this.tapeBlockBytes(block) : null;
    return bytes ? TapeSounds.block(sampleRate, level, block, bytes) : false;
  } // tapeBlockSound

  /** the pilot tone of a block, repeated for as long as the caller lets it play */
  tapePilotSound(sampleRate, level, number) {
    var block = this.tapeBlock(number);
    return block ? TapeSounds.pilot(sampleRate, level, block) : false;
  } // tapePilotSound

  /** data of no content in a block's timing */
  tapeNoiseSound(sampleRate, level, number) {
    var block = this.tapeBlock(number);
    return block ? TapeSounds.noise(sampleRate, level, block) : false;
  } // tapeNoiseSound

  /**
   * How long a block with bytes plays, in ms, **as it sounds** — a fallback
   * timer has to count with the rounding of the pulses to whole samples
   * (the lesson of Bobby Bearing, 2026-11-02).
   * @param {number} number - The block, 1-6.
   * @returns {number} Milliseconds, 0 without the data.
   */
  tapeBlockMs(number) {
    var sampleRate = this.getSampleRate();
    var audioData = this.tapeBlockSound(sampleRate, 1, number);
    return audioData ? TapeSounds.duration(audioData, sampleRate) : 0;
  } // tapeBlockMs

  createAudioHandler(bus, options) {
    var audioHandler = false;
    var volume = this.volumeLevel(this.volume.sounds);

    if (options.audioSilentHandler != 'disable' && volume == 0.0) {
      return new AudioSilentHandler(this.app);
    }

    if (this.unsupportedAudioBus == false) {
      this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioHandler', false);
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

    var sampleRate = this.getSampleRate();
    var level = this.volumeLevel(this.volume.sounds);
    var tape = /^tape(Block|Pilot|Noise)(\d+)$/.exec(sound);
    // every sound is made once and kept in the bus's cache (the tape's
    // blocks, the key's click and the SOUNDS sample too — the operator,
    // 2026-12-26); they carry the slider's level, a slider moved empties
    // the cache (refreshVolume)
    if (tape) {
      return this.keep(bus, sound, this['tape'+tape[1]+'Sound'](sampleRate, level, Number(tape[2])));
    }
    switch (sound) {
      case 'keyboardSound': return this.keep(bus, sound, ZXMachineSounds.keyClick(sampleRate, level));
      case 'volumeSample': return this.keep(bus, sound, this.volumeSample(sampleRate, level));
      case 'titleTune': return this.keep(bus, sound, this.titleTuneSound(sampleRate, level));
    }
    return false;
  } // audioData

  /**
   * Keeps a prepared sound in the bus's cache — the cache is the bus's: a
   * bus opened again has the slider's level anew.
   * @param {string} bus - The bus.
   * @param {string} sound - The name.
   * @param {Object|boolean} data - The prepared sound, or false.
   * @returns {Object|boolean} `data`.
   */
  keep(bus, sound, data) {
    if (data && this.audioDataCache[bus]) {
      this.audioDataCache[bus][sound] = data;
    }
    return data;
  } // keep

  /**
   * ★ The writes of the whole title tune (`$F678`), made once.
   * @returns {Object|boolean} `{writes, length}` in T states, or false without the data.
   */
  titleTuneRun() {
    if (!this.tuneRun) {
      var tune = this.getTitleTune();
      this.tuneRun = tune ? tune.tune() : null;
    }
    return this.tuneRun || false;
  } // titleTuneRun

  /**
   * ★ The original's title tune (`$F678`), all of its 90 notes, as the
   * title plays it (mainModel.js); the event `titleTuneEnd` comes when its
   * last pulse is over.
   * @returns {Object|boolean} svision pulse data, or false without data/zx/sound.json.
   */
  titleTuneSound(sampleRate, level) {
    var run = this.titleTuneRun();
    var data = run ? TitleTune.audioData(run, sampleRate, level) : false;
    if (data) {
      data.events = {};
      data.events[data.pulses.length] = {id: 'titleTuneEnd'};
    }
    return data;
  } // titleTuneSound

  /**
   * How long the title tune takes, as the original's routine does from its
   * first instruction to its return.
   * @returns {number} Milliseconds, 0 without the data.
   */
  titleTuneMs() {
    var run = this.titleTuneRun();
    return run ? run.length*1000/TitleTune.CLOCK : 0;
  } // titleTuneMs

  /**
   * The sample of the SOUNDS dialog: ★ the first phrase of the original's
   * title tune (`$F678`) — its first `SAMPLE_NOTES` notes, by the
   * original's player (titleTune.js). Without data/zx/sound.json the
   * machine's: the rising scale the ROM beeps.
   * @returns {Object} svision pulse data.
   */
  volumeSample(sampleRate, level) {
    var tune = this.getTitleTune();
    var sample = tune ? TitleTune.audioData(tune.tune(AudioManager.SAMPLE_NOTES), sampleRate, level) : false;
    return sample || ZXMachineSounds.basicBeeps(sampleRate, level);
  } // volumeSample

  /**
   * A slider moved while its bus is open (the volume dialog): what the bus
   * has prepared carries the level it was made at, so it is made anew.
   * @param {string} bus - The bus whose level may have changed.
   */
  refreshVolume(bus) {
    if (this.audioDataCache[bus]) {
      this.audioDataCache[bus] = {};
    }
  } // refreshVolume

  volumeLevel(volume) {
    var levels = [0, 0.005, 0.01, 0.02, 0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.29];
    return levels[volume];
  } // volumeLevel

} // AudioManager

/** the block of the tape that carries the loading picture */
AudioManager.SCREEN_BLOCK = 3;
