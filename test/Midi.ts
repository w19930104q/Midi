import { expect } from "chai";
import { writeMidi } from "midi-file";
import { readFileSync, unlinkSync, writeFileSync } from "fs";
import { resolve } from "path";
import { Midi } from "../src/Midi";
// add fetch to the window so that the fetch function could work
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fetch = require("node-fetch");
// eslint-disable-next-line @typescript-eslint/ban-ts-ignore
// @ts-ignore
global.fetch = fetch;
import { createServer } from "http-server";

context("Midi", () => {

	describe("empty constructor", () => {

		it("has the correct number of tracks", () => {
			const midi = new Midi();
			expect(midi.tracks.length).to.equal(0);
		});

		it("can get/set name", () => {
			const midi = new Midi();
			expect(midi.name).to.equal("");

			midi.name = "test";
			expect(midi.name).to.equal("test");
		});

		it("can add a track", () => {
			const midi = new Midi();
			expect(midi.tracks).to.have.length(0);

			const track = midi.addTrack();
			expect(midi.tracks).to.have.length(1);

			expect(track.notes).to.have.length(0);

			// add note to the empty track
			track.addNote({
				midi: 44,
				time: 0
			});
			expect(track.notes).to.have.length(1);
		});
	});

	describe("meta events with channel state", () => {
		it("keeps section and lyric events from changing drum channel grouping", () => {
			const midi = new Midi(writeMidi({
				header: {
					format: 1,
					numTracks: 3,
					ticksPerBeat: 480,
				},
				tracks: [
					[
						{ deltaTime: 0, type: "trackName", meta: true, text: "Conductor" },
						{ deltaTime: 0, type: "setTempo", meta: true, microsecondsPerBeat: 500000 },
						{ deltaTime: 10000, type: "endOfTrack", meta: true },
					],
					[
						{ deltaTime: 0, type: "trackName", meta: true, text: "Piano" },
						{ deltaTime: 0, type: "programChange", channel: 0, programNumber: 0 },
						{ deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 90 },
						{ deltaTime: 240, type: "noteOff", channel: 0, noteNumber: 60, velocity: 64 },
						{ deltaTime: 720, type: "noteOn", channel: 0, noteNumber: 64, velocity: 90 },
						{ deltaTime: 120, type: "noteOff", channel: 0, noteNumber: 64, velocity: 64 },
						{ deltaTime: 600, type: "endOfTrack", meta: true },
					],
					[
						{ deltaTime: 0, type: "trackName", meta: true, text: "Drum" },
						{ deltaTime: 0, type: "marker", meta: true, text: "Verse" },
						{ deltaTime: 0, type: "lyrics", meta: true, text: "Verse line" },
						{ deltaTime: 0, type: "channelPrefix", meta: true, channel: 9 },
						{ deltaTime: 0, type: "programChange", channel: 9, programNumber: 0 },
						{ deltaTime: 0, type: "noteOn", channel: 9, noteNumber: 36, velocity: 100 },
						{ deltaTime: 120, type: "noteOff", channel: 9, noteNumber: 36, velocity: 64 },
						{ deltaTime: 840, type: "marker", meta: true, text: "Chorus" },
						{ deltaTime: 0, type: "lyrics", meta: true, text: "Chorus line" },
						{ deltaTime: 0, type: "channelPrefix", meta: true, channel: 0 },
						{ deltaTime: 0, type: "noteOn", channel: 9, noteNumber: 38, velocity: 110 },
						{ deltaTime: 120, type: "noteOff", channel: 9, noteNumber: 38, velocity: 64 },
						{ deltaTime: 360, type: "noteOn", channel: 9, noteNumber: 42, velocity: 120 },
						{ deltaTime: 120, type: "noteOff", channel: 9, noteNumber: 42, velocity: 64 },
						{ deltaTime: 440, type: "endOfTrack", meta: true },
					],
				],
			}));

			expect(midi.tracks).to.have.length(2);
			expect(midi.tracks[0].name).to.equal("Piano");
			expect(midi.tracks[0].channel).to.equal(0);
			expect(midi.tracks[1].name).to.equal("Drum");
			expect(midi.tracks[1].channel).to.equal(9);
			expect(midi.tracks[1].instrument.percussion).to.equal(true);
			expect(midi.tracks[1].notes.map(note => [note.midi, note.ticks])).to.deep.equal([
				[36, 0],
				[38, 960],
				[42, 1440],
			]);
			expect(midi.header.meta.map(event => event.text)).to.include.members([
				"Verse",
				"Verse line",
				"Chorus",
				"Chorus line",
			]);

			const resaved = new Midi(midi.toArray());
			expect(resaved.tracks).to.have.length(2);
			expect(resaved.tracks[0].channel).to.equal(0);
			expect(resaved.tracks[1].name).to.equal("Drum");
			expect(resaved.tracks[1].channel).to.equal(9);
			expect(resaved.tracks[1].notes.map(note => [note.midi, note.ticks])).to.deep.equal([
				[36, 0],
				[38, 960],
				[42, 1440],
			]);
			expect(resaved.header.meta.map(event => event.text)).to.include.members([
				"Verse",
				"Verse line",
				"Chorus",
				"Chorus line",
			]);
		});
	});

	describe("from a file", () => {

		it("has a duration", () => {
			const midi = new Midi(readFileSync(resolve(__dirname, "./midi/debussy/childrens_corner_1.mid")));
			expect(midi.duration).to.be.closeTo(143, 0.5);
		});

		it("has a duration in ticks", () => {
			const midi = new Midi(readFileSync(resolve(__dirname, "./midi/debussy/childrens_corner_1.mid")));
			expect(midi.durationTicks).to.equal(144240);
		});
	});

	describe("from a url", () => {

		let server = null;
		before(done => {
			server = createServer({
				root: resolve(__dirname, "./midi"),
			});
			server.listen(9999, () => done());
		});

		after(() => {
			server.close();
		});

		it("can use static fromUrl method", async () => {
			const url = "http://localhost:9999/bach/bach_847.mid";
			const midi = await Midi.fromUrl(url);
			expect(midi.name).to.include("Das wohltemperierte Klavier I - Praeludium und Fuge 2 in c-Moll BWV 847");
		});

		it("throws an error when theres no file", async () => {
			const url = "http://localhost:9999/bach/nope.mid";
			let threwError = false;
			try {
				await Midi.fromUrl(url);
			} catch (e) {
				threwError = true;
			}
			expect(threwError).to.be.true;

		});
	});

	context("clone", () => {

		it("can clone a midi file", () => {
			const midi = new Midi(readFileSync(resolve(__dirname, "./midi/bach/bach_846.mid")));
			const clone = midi.clone();
			expect(midi.toJSON()).to.deep.equal(clone.toJSON());
		});

		it("changes to the clone dont change the original", () => {
			const original = new Midi(readFileSync(resolve(__dirname, "./midi/bach/bach_846.mid")));
			const clone = original.clone();
			// change the clone
			clone.tracks[0].notes[0].ticks = 111;
			// shouldnt affect the original
			expect(original.tracks[0].notes[0].ticks).to.not.equal(111);
		});
	});

	context("roundtrip", () => {

		it("can encode and decode header keySignatures", () => {
			const original = new Midi();
			original.fromJSON({
				header: {
					name: "test",
					tempos: [
					],
					timeSignatures: [
					],
					meta: [

					],
					ppq: 480,
					keySignatures: [
						{
							key: "C",
							scale: "major",
							ticks: 0,
						},
						{
							key: "Cb",
							scale: "major",
							ticks: 1,
						},
						{
							key: "C#",
							scale: "major",
							ticks: 2,
						},
						{
							key: "Ab",
							scale: "minor",
							ticks: 3,
						},
						{
							key: "C",
							scale: "minor",
							ticks: 4,
						},
						{
							key: "D#",
							scale: "minor",
							ticks: 5,
						},
						{
							key: "A#",
							scale: "minor",
							ticks: 6,
						},
					],
				},
				tracks: [],
			});

			const copy = new Midi(original.toArray());

			expect(original.toJSON()).to.deep.equal(copy.toJSON());
		});
	});
});
