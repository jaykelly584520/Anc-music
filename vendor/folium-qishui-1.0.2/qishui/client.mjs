//#region sources/qishui/client/qishuiTransport.ts
const QISHUI_BRIDGE_FAILED = "Qishui desktop request failed";
const STAGES = [
	"access-code",
	"ticket",
	"account"
];
let env = null;
/** Connects the transport to the host; the last one given is used. */
const connectQishuiTransport = (next) => {
	env = next;
};
const host = () => {
	if (!env) throw new Error("[Qishui] the transport is not connected (activate has not run)");
	return env;
};
const CODES = /* @__PURE__ */ new Set([
	"auth-required",
	"unsupported",
	"not-public",
	"unavailable",
	"not-playable",
	"preview-only",
	"subscription-required",
	"region-restricted",
	"network",
	"invalid-response"
]);
const refusals = /* @__PURE__ */ new WeakSet();
/** The refusal an error of a Qishui request carries, or null for any other error. */
const qishuiRefusalOf = (error) => {
	const cause = error instanceof Error ? error.cause : void 0;
	return typeof cause === "object" && cause !== null && refusals.has(cause) ? cause : null;
};
/** An error of the host's, with Qishui's code (or `invalid-response` for one the host does not know) and sentence. */
const qishuiError = (code, message, cause) => host().error(CODES.has(code) ? code : "invalid-response", message, cause === void 0 ? void 0 : { cause });
let lastFailure = null;
const getQishuiLastFailure = () => lastFailure;
const isLoginOperation = (operation) => operation.startsWith("login_");
async function requestQishui(operation, params = {}) {
	const transport = host();
	if (operation === "login_qr_key") lastFailure = null;
	let result;
	try {
		result = await transport.call("request", operation, params);
	} catch (error) {
		throw qishuiError("network", QISHUI_BRIDGE_FAILED, error);
	}
	if (!result.ok) {
		const stage = STAGES.find((stage) => stage === result.error.stage) ?? null;
		const upstreamCode = typeof result.error.upstreamCode === "string" && /^\d{1,12}$/.test(result.error.upstreamCode) ? result.error.upstreamCode : void 0;
		const code = CODES.has(result.error.code) ? result.error.code : "invalid-response";
		if (isLoginOperation(operation)) lastFailure = {
			stage,
			code,
			upstreamCode
		};
		const refusal = Object.freeze({
			stage,
			...upstreamCode ? { upstreamCode } : {}
		});
		refusals.add(refusal);
		throw qishuiError(code, result.error.message, refusal);
	}
	return result.data;
}
function sniffImageType(bytes) {
	const starts = (...head) => head.every((byte, index) => bytes[index] === byte);
	if (starts(137, 80, 78, 71)) return "image/png";
	if (starts(255, 216, 255)) return "image/jpeg";
	if (starts(71, 73, 70, 56)) return "image/gif";
	if (starts(82, 73, 70, 70) && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80) return "image/webp";
	return null;
}
const RASTER_TYPES = /* @__PURE__ */ new Set([
	"image/png",
	"image/jpeg",
	"image/gif",
	"image/webp",
	"image/avif"
]);
async function readQishuiSceneIcon(raw) {
	const url = new URL(raw);
	if (url.protocol !== "https:" || !/(?:^|\.)douyinpic\.com$/.test(url.hostname) || url.username || url.password) throw new Error("Invalid scene artwork URL");
	const response = await fetch(url.href, {
		credentials: "omit",
		redirect: "error",
		signal: AbortSignal.timeout(8e3)
	});
	const declared = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
	if (!response.ok || !declared.startsWith("image/")) throw new Error("Scene artwork is unavailable");
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.length > 524288) throw new Error("Scene artwork is too large");
	const type = sniffImageType(bytes) ?? (RASTER_TYPES.has(declared) ? declared : null);
	if (!type) throw new Error("Scene artwork is not a raster image");
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return `data:${type};base64,${btoa(binary)}`;
}
//#endregion
//#region sources/qishui/client/qishuiNormalize.ts
const record = (raw) => raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
const text = (value) => value == null ? "" : String(value);
function qishuiImage(raw) {
	if (typeof raw === "string") return raw.startsWith("https://") ? raw : "";
	const value = record(raw);
	const url = Array.isArray(value.urls) ? value.urls.find((item) => typeof item === "string" && item.startsWith("https://")) : "";
	if (!url) return "";
	return value.uri && url.endsWith("/") ? `${url}${value.uri}${value.template_prefix ? `~${value.template_prefix}-image.image` : ""}` : url;
}
const artistOf = (artist) => ({
	id: text(artist.id),
	name: text(artist.name),
	...artist.id ? {} : { ref: false }
});
function normalizeQishuiSong(raw) {
	const song = record(raw);
	const base = record(song.base_info);
	const id = text(base.id || song.id);
	if (!/^\d+$/.test(id)) throw qishuiError("invalid-response", "Qishui track ID is missing");
	const related = record(song.related_info);
	const album = record(related.album_link);
	const composers = record(base.song_maker_team).composers;
	const listed = Array.isArray(related.artist_links) ? related.artist_links : composers;
	const artists = Array.isArray(listed) ? listed.map(record) : [];
	return {
		id,
		title: text(base.name),
		durationMs: Math.max(0, Number(base.duration_ms) || 0),
		artists: artists.filter((artist) => artist.name).map(artistOf),
		album: {
			id: text(album.id),
			name: text(album.name),
			coverUrl: qishuiImage(record(song.display_info).cover_url),
			ref: false
		}
	};
}
function normalizeQishuiCollection(raw, type = "playlist") {
	const item = record(raw);
	const base = record(item.base_info);
	if (!base.id) throw qishuiError("invalid-response", "Qishui collection ID is missing");
	const owner = record(record(item.relation_info).owner);
	const trackCount = record(item.resource_cnt).track_cnt;
	return {
		id: text(base.id),
		type,
		name: text(base.title || base.name),
		coverUrl: qishuiImage(type === "artist" ? base.url_avatar : record(item.display_info).url_cover),
		description: text(base.desc || base.intro),
		...trackCount == null ? {} : { trackCount: Number(trackCount) },
		...owner.id ? { creator: {
			id: text(owner.id),
			nickname: text(owner.nickname)
		} } : {},
		...item.isOwned == null ? {} : { isOwned: Boolean(item.isOwned) },
		data: { ownerId: text(base.owner_id || owner.id) },
		...Number(base.type) === 1 && item.isOwned === true ? { isLiked: true } : {}
	};
}
function normalizeQishuiUser(raw) {
	const user = record(raw);
	if (!user.id) throw qishuiError("invalid-response", "Qishui account ID is missing");
	return {
		id: text(user.id),
		nickname: text(user.nickname),
		avatarUrl: qishuiImage(user.avatar),
		vipType: user.isVip ? 1 : 0
	};
}
/** The owner id a playlist was read with (`data.ownerId`), which its songs are asked with. */
const qishuiOwnerOf = (collection) => typeof collection?.data?.ownerId === "string" ? collection.data.ownerId : "";
//#endregion
//#region sources/qishui/client/qishuiSceneCover.ts
const covers = /* @__PURE__ */ new Map();
const PALETTES = [
	[222, 270],
	[166, 215],
	[304, 248],
	[24, 346],
	[190, 239],
	[258, 323],
	[145, 194],
	[345, 26]
];
function createQishuiSceneCover(id, iconUrl) {
	const key = `${id}:${iconUrl}`;
	const kept = covers.get(key);
	if (kept) return kept;
	let withoutIcon = false;
	const task = (async () => {
		let icon = "";
		if (iconUrl) try {
			icon = await readQishuiSceneIcon(iconUrl);
		} catch (error) {
			console.warn("[Qishui] Scene artwork uses its vector background", error);
			withoutIcon = true;
		}
		const seed = [...id].reduce((value, char) => value * 31 + char.charCodeAt(0) >>> 0, 7);
		const [a, b] = PALETTES[seed % PALETTES.length];
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
<defs>
<linearGradient id="base" x2="1" y2="1"><stop stop-color="hsl(${a},35%,12%)"/><stop offset="1" stop-color="hsl(${b},29%,7%)"/></linearGradient>
<radialGradient id="light"><stop stop-color="hsl(${a},65%,49%)" stop-opacity=".54"/><stop offset="1" stop-color="hsl(${a},60%,30%)" stop-opacity="0"/></radialGradient>
<radialGradient id="warm"><stop stop-color="hsl(${b},60%,44%)" stop-opacity=".38"/><stop offset="1" stop-color="hsl(${b},60%,25%)" stop-opacity="0"/></radialGradient>
<linearGradient id="disc" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".065"/><stop offset="1" stop-color="#fff" stop-opacity=".012"/></linearGradient>
</defs>
<path fill="url(#base)" d="M0 0H640V640H0Z"/>
<ellipse fill="url(#light)" cx="105" cy="130" rx="500" ry="420"/>
<ellipse fill="url(#warm)" cx="590" cy="570" rx="450" ry="460"/>
<g fill="none" stroke="#fff" stroke-opacity=".055">
<path d="M-90 520C120 ${220 + seed % 120} 430 140 740 280"/>
<path d="M-90 550C120 ${250 + seed % 120} 430 170 740 310"/>
<path d="M-90 580C120 ${280 + seed % 120} 430 200 740 340"/>
</g>
<circle cx="320" cy="320" r="110" fill="url(#disc)" stroke="#fff" stroke-opacity=".09"/>
<circle cx="320" cy="320" r="134" fill="none" stroke="#fff" stroke-opacity=".035"/>
${icon ? `<image href="${icon}" x="256" y="256" width="128" height="128" opacity=".9" style="mix-blend-mode:screen"/>` : ""}
</svg>`;
		return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
	})();
	covers.set(key, task);
	while (covers.size > 64) covers.delete(covers.keys().next().value);
	task.then(() => {
		if (withoutIcon && covers.get(key) === task) covers.delete(key);
	});
	return task;
}
//#endregion
//#region sources/qishui/client/qishuiCatalog.ts
const RECENT_ID = "recent-played";
function createQishuiCatalog(env) {
	const recentCollection = async () => ({
		id: RECENT_ID,
		type: "history",
		name: env.translate("recentPlayed"),
		isOwned: false,
		coverUrl: await createQishuiSceneCover(RECENT_ID, "")
	});
	return {
		catalog: {
			async getPlaylistTracks(id, limit, offset, collection) {
				const page = id === RECENT_ID ? await requestQishui("recent_played", {
					limit,
					offset
				}) : await requestQishui("playlist_tracks", {
					id,
					limit,
					offset,
					ownerId: qishuiOwnerOf(collection)
				});
				return {
					...page,
					items: page.items.map(normalizeQishuiSong)
				};
			},
			async getPlaylistDetail(id, collection) {
				if (id === RECENT_ID) return recentCollection();
				const raw = await requestQishui("playlist_detail", {
					id,
					limit: 1,
					ownerId: qishuiOwnerOf(collection)
				});
				if (!raw) return null;
				const detail = normalizeQishuiCollection({
					...record(raw),
					isOwned: collection?.isOwned ?? record(raw).isOwned
				});
				return {
					...collection,
					...detail,
					...collection?.isLiked === true ? { isLiked: true } : {}
				};
			},
			async getArtistSongs(id, limit, offset) {
				const page = await requestQishui("artist_songs", {
					id,
					limit,
					offset
				});
				return {
					...page,
					items: page.items.map(normalizeQishuiSong)
				};
			},
			async getArtistDetail(id) {
				const raw = await requestQishui("artist_detail", { id });
				return raw ? normalizeQishuiCollection(raw, "artist") : null;
			}
		},
		library: {
			async getUserPlaylists(_userId, limit, offset) {
				const first = offset === 0;
				const page = await requestQishui("user_playlists", {
					limit: first ? Math.max(1, limit - 1) : limit,
					offset: Math.max(0, offset - 1)
				});
				const rows = first && limit === 1 ? [] : page.items.map((item) => normalizeQishuiCollection(item));
				const items = [...first ? [await recentCollection()] : [], ...rows];
				return {
					items,
					hasMore: first && limit === 1 ? page.items.length > 0 || page.hasMore : page.hasMore,
					nextOffset: offset + items.length,
					...page.total === void 0 ? {} : { total: page.total + 1 }
				};
			},
			async getLikedSongIds() {
				const data = await requestQishui("liked_songs");
				const ids = data.ids;
				if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !/^\d+$/.test(id)) || typeof data.whole !== "boolean") throw qishuiError("invalid-response", "Qishui liked songs are missing");
				console.info("[Qishui] Liked songs read", {
					count: ids.length,
					whole: data.whole
				});
				return {
					ids,
					whole: data.whole
				};
			}
		}
	};
}
//#endregion
//#region sources/qishui/client/qishuiLyrics.ts
function toQishuiLyrics(raw) {
	const info = record(raw);
	const entity = record(info.lyric_entity);
	const content = typeof entity.content === "string" ? entity.content.replace(/\u0000/g, "") : "";
	if (!content.trim()) return null;
	const translations = record(info.lang_translations);
	const translated = record(translations["zh-CN"] || translations["ZH-HANS-CN"] || Object.values(translations)[0]);
	const translation = typeof translated.content === "string" ? translated.content : "";
	const isKrc = entity.type === "krc";
	const track = {
		format: isKrc ? "krc" : "lrc",
		text: content,
		...translation ? {
			translationText: translation,
			translationFormat: translated.type === "krc" ? "krc" : "lrc"
		} : {}
	};
	return isKrc ? {
		main: track,
		wordByWord: track
	} : { main: track };
}
/**
* A memory of what was used, kept for as long as the adapter that made it holds it (nothing is
* stored). It is kept by scope: a key the adapter chooses for the things that take turns with
* each other, the same key in every read (a shelf's id for its entries, a word for the songs
* asked with). The memory keeps the order of use itself: what is noted later was used later,
* within one read too, so that a list of any length is gone through evenly.
*/
const createHandedOut = () => {
	/** By scope, each key with its place in the order of use; a scope's keys stand in that order, the one used longest ago first. */
	const scopes = /* @__PURE__ */ new Map();
	let uses = 0;
	return {
		/** Whether `key` was used in `scope`, as far as the scope remembers. */
		has: (scope, key) => scopes.get(scope)?.has(key) ?? false,
		/**
		* `candidates` in the order to use them in: the ones never used in `scope` first, in the
		* order they came in, then the others, the one used longest ago first.
		*/
		inTurn(scope, candidates, keyOf) {
			const usedAt = scopes.get(scope);
			const placeOf = (candidate) => usedAt?.get(keyOf(candidate)) ?? -Infinity;
			return [...candidates].sort((left, right) => placeOf(left) === placeOf(right) ? 0 : placeOf(left) - placeOf(right));
		},
		/** Notes that `keys` were used in `scope`, now and in this order. */
		note(scope, keys) {
			const usedAt = scopes.get(scope) ?? /* @__PURE__ */ new Map();
			scopes.set(scope, usedAt);
			for (const key of keys) {
				usedAt.delete(key);
				usedAt.set(key, uses += 1);
			}
			for (const key of usedAt.keys()) {
				if (usedAt.size <= 5e3) break;
				usedAt.delete(key);
			}
		}
	};
};
/** A cursor of the read numbered `read`: the number, then what the adapter says in it. */
const stampCursor = (read, words) => `${read}:${words}`;
/** What a cursor says, where it is of the read numbered `read`; null for a cursor of another read. */
const cursorWords = (cursor, read) => {
	const at = cursor.indexOf(":");
	return at > 0 && Number(cursor.slice(0, at)) === read ? cursor.slice(at + 1) : null;
};
//#endregion
//#region packages/folium-source-kit/src/fmModes.ts
const mode = (id, labelFallback, ...keywords) => Object.freeze({
	id,
	labelFallback,
	keywords: Object.freeze(keywords)
});
/**
* The standard modes in the order a picker shows them. SCENE_RCMD sits last: it is the only mode the scene row can
* select on the listener's behalf, so the row below it reads as its continuation.
*/
const PERSONAL_FM_MODE_INFO = Object.freeze([
	mode("DEFAULT", "Default", "moren", "mr"),
	mode("FAMILIAR", "Familiar", "shuxi", "sx"),
	mode("EXPLORE", "Explore", "tansuo", "ts"),
	mode("PUZZLE_MODE_RCMD", "Puzzle", "pintu", "pt"),
	mode("SCENE_RCMD", "Scene", "changjing", "cj")
]);
/**
* The `modes` of a personal FM catalogue: the standard modes among `ids`, in the standard order (not the order of
* `ids`), each named by `label(id)` (a source hands `folium.i18n.key(…)` of its own locale files) and carrying its
* keywords. An id that is no standard mode is left out.
*
* ```ts
* modes: personalFmModes(['DEFAULT', 'FAMILIAR', 'EXPLORE', 'SCENE_RCMD'], id => folium.i18n.key(`fm.mode.${id}`)),
* ```
*/
const personalFmModes = (ids, label) => PERSONAL_FM_MODE_INFO.filter((info) => ids.includes(info.id)).map((info) => ({
	id: info.id,
	label: label(info.id),
	keywords: [...info.keywords]
}));
//#endregion
//#region sources/qishui/client/qishuiExplore.ts
let read = 0;
let batches = 0;
let handedOut = createHandedOut();
let shown = /* @__PURE__ */ new Set();
const TRIES_PER_BATCH = 3;
function clearQishuiExplore() {
	read++;
	batches = 0;
	handedOut = createHandedOut();
	shown = /* @__PURE__ */ new Set();
}
async function nextItems(first, mine) {
	const seen = shown;
	let hasMore = true;
	for (let attempt = 0; attempt < TRIES_PER_BATCH && hasMore; attempt++) {
		const data = await requestQishui("feed", {
			queue: "explore",
			first: first && attempt === 0,
			limit: 20
		});
		if (mine !== read) return null;
		hasMore = data.hasMore;
		const fresh = [];
		for (const song of data.items.map(normalizeQishuiSong)) {
			if (seen.has(song.id)) continue;
			seen.add(song.id);
			fresh.push(song);
		}
		if (!fresh.length) continue;
		const songs = handedOut.inTurn("stream", fresh, (song) => song.id);
		handedOut.note("stream", songs.map((song) => song.id));
		return {
			items: songs.map((song) => ({
				kind: "song",
				song
			})),
			hasMore
		};
	}
	return {
		items: [],
		hasMore: false
	};
}
/** explore@1; `title` is the stream section's heading. */
const createQishuiExplore = (title) => ({
	async getFeed(cursor) {
		if (cursor) return { sections: [] };
		const mine = ++read;
		shown = /* @__PURE__ */ new Set();
		const page = await nextItems(true, mine);
		if (!page) return { sections: [] };
		batches = 1;
		console.info("[Qishui] Explore stream read", { count: page.items.length });
		return {
			sections: [{
				id: "stream",
				title,
				items: page.items,
				...page.hasMore ? { moreCursor: stampCursor(mine, "stream") } : {}
			}],
			refreshReadsAnew: true
		};
	},
	async getSectionItems(cursor) {
		if (cursorWords(cursor, read) !== "stream" || batches >= 10) return { items: [] };
		const mine = read;
		const page = await nextItems(false, mine);
		if (!page) return { items: [] };
		batches++;
		return {
			items: page.items,
			...page.hasMore && batches < 10 ? { moreCursor: stampCursor(mine, "stream") } : {}
		};
	}
});
//#endregion
//#region sources/qishui/client/qishuiRecommendations.ts
let catalogTask = null;
let catalogAt = 0;
let scenes = [];
let generation = 0;
function clearQishuiRecommendations() {
	generation++;
	catalogTask = null;
	scenes = [];
	catalogAt = 0;
}
function createQishuiRecommendations(env) {
	const getCatalog = async () => {
		if (!catalogTask || Date.now() - catalogAt > 6e5) {
			catalogAt = Date.now();
			const mine = generation;
			const task = requestQishui("feed_modes").then((rows) => {
				const seen = /* @__PURE__ */ new Set();
				const read = rows.filter((row) => /^\d+$/.test(row.id) && row.name && !seen.has(row.id) && Boolean(seen.add(row.id)));
				if (mine === generation) scenes = read;
				const groups = [...new Set(read.map((scene) => scene.group))];
				return {
					modes: personalFmModes([
						"DEFAULT",
						"FAMILIAR",
						"EXPLORE",
						"SCENE_RCMD"
					], (id) => env.text(`fm.mode.${id}`)),
					categories: groups.map((group, index) => ({
						id: `group-${index}`,
						label: group
					})),
					scenes: read.map((scene) => ({
						id: scene.id,
						category: `group-${groups.indexOf(scene.group)}`,
						label: scene.name,
						keywords: [scene.name, scene.id]
					}))
				};
			}).catch((error) => {
				if (catalogTask === task) catalogTask = null;
				throw error;
			});
			catalogTask = task;
		}
		return catalogTask;
	};
	return {
		personalFmModes: true,
		async dislikeSong(id) {
			await requestQishui("dislike_song", {
				id,
				disliked: true
			});
			console.info("[Qishui] Recommendation disliked");
			return {};
		},
		getPersonalFmCatalog: () => getCatalog(),
		async getPersonalFm(options) {
			const mode = options?.mode;
			return (await requestQishui("feed", {
				queue: "fm",
				limit: 20,
				...mode === "SCENE_RCMD" ? { scene: options?.submode } : {},
				...mode === "FAMILIAR" ? { preference: "familiar" } : mode === "EXPLORE" ? { preference: "fresh" } : {}
			})).items.map(normalizeQishuiSong);
		},
		async getRecommendedCollections(limit) {
			await getCatalog();
			return Promise.all(scenes.slice(0, limit).map(async (scene) => ({
				id: `scene-${scene.id}`,
				type: "radio",
				name: scene.name,
				description: scene.group,
				coverUrl: await createQishuiSceneCover(scene.id, qishuiImage(scene.coverUrl)),
				personalFm: {
					mode: "SCENE_RCMD",
					scene: scene.id
				}
			})));
		}
	};
}
//#endregion
//#region sources/qishui/client/qishuiMutations.ts
/** The track id of a song handed as a DTO or as its id. */
const qishuiSongId = (song) => typeof song === "object" ? song.id : song;
const editable = (playlist) => playlist.type === "playlist" && playlist.isOwned === true && playlist.isLiked !== true;
const qishuiMutations = {
	canAddToPlaylist: editable,
	canEditPlaylistTracks: editable,
	async likeSong(song, liked) {
		await requestQishui("like_song", {
			id: qishuiSongId(song),
			liked
		});
		console.info("[Qishui] Song like changed", { liked });
	},
	async updatePlaylistTracks(operation, playlist, tracks) {
		if (typeof playlist !== "object" || !editable(playlist)) throw qishuiError("unsupported", "Playlist is not an owned Qishui playlist");
		if (!tracks.length) return;
		if (tracks.length > 100) throw qishuiError("unsupported", "Select at most 100 tracks per operation");
		await requestQishui(operation === "add" ? "playlist_add_tracks" : "playlist_remove_tracks", {
			id: playlist.id,
			ids: tracks.map(qishuiSongId)
		});
		console.info("[Qishui] Playlist tracks changed", {
			operation,
			count: tracks.length
		});
	}
};
//#endregion
//#region sources/qishui/client/qishuiPlayback.ts
const PLAYABLE = Object.freeze({ state: "playable" });
const RESTRICTED = Object.freeze({
	state: "unknown",
	reason: "restricted"
});
const UNKNOWN = Object.freeze({ state: "unknown" });
const checks = /* @__PURE__ */ new Map();
let revision = 0;
function clearQishuiPlayback() {
	revision++;
	checks.clear();
}
/** Songs from raw track records, with their playability checked in one request where that can be read. */
async function readQishuiSongs(raw) {
	const songs = raw.map(normalizeQishuiSong);
	if (!songs.length) return songs;
	const mine = revision;
	try {
		const data = await requestQishui("check_tracks", { ids: songs.map((song) => song.id) });
		if (mine !== revision) return songs;
		const wanted = new Set(songs.map((song) => song.id));
		for (const row of data.statuses) {
			if (!wanted.has(row.id) || !Number.isInteger(row.riskResult) || row.riskResult < 0) continue;
			checks.delete(row.id);
			checks.set(row.id, {
				at: Date.now(),
				availability: row.riskResult === 0 ? PLAYABLE : RESTRICTED
			});
		}
		while (checks.size > 500) checks.delete(checks.keys().next().value);
	} catch (error) {
		console.warn("[Qishui] Track availability check failed", error);
	}
	return songs;
}
const TRACK_NOT_RETURNED = "Qishui did not return the track";
const qishuiSongs = {
	async getSong(id) {
		let raw;
		try {
			raw = await requestQishui("song_detail", { id });
		} catch (error) {
			const code = error?.code;
			if (qishuiRefusalOf(error) && code === "not-playable" && error.message === TRACK_NOT_RETURNED) return null;
			throw error;
		}
		return (await readQishuiSongs([raw]))[0];
	},
	getAvailability(song) {
		const check = checks.get(song.id);
		return check && Date.now() - check.at < 6e4 ? check.availability : UNKNOWN;
	},
	getPageUrl: (song) => `https://music.douyin.com/qishui/share/track?track_id=${encodeURIComponent(song.id)}`
};
/**
* playback.audio@1. A VIP song's clip plays because third-party players get its whole audio encrypted only, not
* because of the account: the notice says so in the mod's own words.
*/
const createQishuiAudio = (previewNotice) => ({
	audioQualityLevels: ["standard"],
	previewNotice,
	getAudioSource: (song, quality) => requestQishui("audio", {
		id: song.id,
		quality
	})
});
//#endregion
//#region sources/qishui/client/qishuiFailure.ts
const PROTECTED_ONLY = "Qishui returned protected audio only; decryption is disabled";
const SIGNED_OUT = "Sign in to Qishui first";
const isSourceError = (error) => error instanceof Error && typeof error.code === "string";
const describeQishuiFailure = (_operation, error) => {
	if (!isSourceError(error)) return null;
	if (error.message === "Qishui desktop request failed") return { case: "local-service-stopped" };
	if (error.code === "auth-required" && error.message === SIGNED_OUT) return { signedOut: true };
	if (error.code === "unsupported" && error.message === PROTECTED_ONLY) return { case: "no-audio" };
	const status = /^Qishui HTTP (\d{3})$/.exec(error.message)?.[1];
	if (status) return { httpStatus: Number(status) };
	const upstreamCode = qishuiRefusalOf(error)?.upstreamCode;
	if (upstreamCode) return { code: upstreamCode };
	return null;
};
//#endregion
//#region sources/qishui/client/qishuiProvider.ts
const isNetworkError = (error) => error?.code === "network";
function clearAccountState() {
	clearQishuiExplore();
	clearQishuiRecommendations();
	clearQishuiPlayback();
}
/** The source of the manifest's `sources[0]` (id `qishui`). */
const createQishuiSource = (env) => {
	const { catalog, library } = createQishuiCatalog(env);
	return {
		id: "qishui",
		displayName: "汽水音乐",
		shortName: env.text("name.short"),
		mark: {
			letter: "汽",
			color: "#19a58c"
		},
		describeFailure: describeQishuiFailure,
		capabilities: {
			"search@1": {
				access: "account",
				async searchSongs(query, limit, offset) {
					if (!query.trim()) return {
						items: [],
						hasMore: false,
						nextOffset: offset
					};
					const page = await requestQishui("search", {
						query,
						limit,
						offset
					});
					return {
						...page,
						items: await readQishuiSongs(page.items)
					};
				},
				async searchPlaylists(query, limit, offset) {
					if (!query.trim()) return {
						items: [],
						hasMore: false,
						nextOffset: offset
					};
					const page = await requestQishui("search_playlists", {
						query,
						limit,
						offset
					});
					const items = page.items.flatMap((item) => {
						try {
							return [normalizeQishuiCollection(item)];
						} catch (error) {
							console.warn("[QishuiProvider] Skipped a searched playlist without an id", error);
							return [];
						}
					});
					return {
						...page,
						items
					};
				}
			},
			"songs@1": qishuiSongs,
			"playback.audio@1": createQishuiAudio(env.text("previewNotice")),
			"lyrics@1": {
				crossSource: { name: env.text("name.lyrics") },
				getLyrics: async (song) => toQishuiLyrics(await requestQishui("lyrics", { id: song.id })),
				songIdOf: (id) => /^\d{1,30}$/.test(id) ? id : null
			},
			"auth@1": {
				describeLoginFailure(_step, error) {
					if (isNetworkError(error)) return { case: "unreachable" };
					const refusal = qishuiRefusalOf(error);
					if (!refusal) return null;
					return {
						...refusal.stage === "account" ? { case: "account-not-read" } : {},
						...refusal.upstreamCode ? { code: refusal.upstreamCode } : {},
						...refusal.stage ? { mainCode: refusal.stage } : {}
					};
				},
				async getLoginDiagnostics() {
					const failure = getQishuiLastFailure();
					return failure ? [{
						label: "failure",
						value: `stage=${failure.stage ?? "-"} code=${failure.code} upstreamCode=${failure.upstreamCode ?? "-"}`
					}] : [];
				},
				getLoginTexts: () => ({
					title: env.text("login.title"),
					note: env.text("login.note")
				}),
				signInRanOut: clearAccountState,
				async getLoginStatus() {
					const user = await requestQishui("login_status");
					return user ? normalizeQishuiUser(user) : null;
				},
				async startLogin() {
					return (await requestQishui("login_qr_key")).key;
				},
				async createQr(key) {
					return (await requestQishui("login_qr_create", { key })).imageUrl;
				},
				async checkLogin(key) {
					try {
						const result = await requestQishui("login_qr_check", { key });
						if (result.state === "confirmed") clearAccountState();
						return result;
					} catch (error) {
						if (isNetworkError(error)) return {
							state: "error",
							transient: true,
							failure: { case: "unreachable" }
						};
						throw error;
					}
				},
				async cancelLogin(key) {
					await requestQishui("login_qr_cancel", { key });
				},
				getLoginTtlMs: () => 3e5,
				async logout() {
					clearAccountState();
					await requestQishui("logout");
				}
			},
			"catalog@1": catalog,
			"library@1": library,
			"explore@1": createQishuiExplore(env.text("recommended")),
			"recommendations@1": createQishuiRecommendations(env),
			"mutations@1": qishuiMutations
		}
	};
};
//#endregion
//#region sources/qishui/client/index.ts
/** client 入口。 */
function activate(folium) {
	connectQishuiTransport({
		call: (name, ...args) => folium.rpc.call(name, ...args),
		error: (code, message, details) => folium.sources.error(code, message, details)
	});
	folium.sources.register(createQishuiSource({
		text: (key) => folium.i18n.key(key),
		translate: (key) => folium.i18n.text(key)
	}));
}
//#endregion
export { activate as default };
