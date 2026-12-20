//#region \0rolldown/runtime.js
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod), cb = null), mod.exports);
//#endregion
//#region node_modules/qishui-music-api/src/protocol.cjs
var require_protocol = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { createPrivateKey, generateKeyPairSync, randomBytes, sign } = require("node:crypto");
	const isAccountId = (value) => typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\s\x00-\x1f\x7f]/u.test(value);
	const isQishuiDeviceId = (value) => typeof value === "string" && /^\d{19}$/.test(value);
	const createQishuiDeviceId = () => (randomBytes(8).readBigUInt64BE() % 9000000000000000000n + 1000000000000000000n).toString();
	const QISHUI_UA = "LunaOpenSDK/1.0.10";
	const QISHUI_PREFIX = "/api/luna/v1/platform";
	const QISHUI_CLIENT_KEY = "aw4bbxfujo741d09";
	const QISHUI_COMMON = {
		aid: "765213",
		app_id: "765213",
		app_name: "byte_autoservice_lite",
		version_code: "100010",
		version_name: "1.0.10",
		channel: "bydSong",
		sdk_aid: "753999",
		caller_name: "luna_open_sdk",
		sdk_version_code: "100000100",
		sdk_version_name: "0.0.1",
		sdk_channel: "Test",
		vehicle_type: "BYD",
		device_brand: "BYD",
		device_type: "BYD",
		device_platform: "android",
		resolution: "1920x1080",
		os_version: "13",
		ac: "wifi"
	};
	function qishuiParams(deviceId) {
		return new URLSearchParams({
			...QISHUI_COMMON,
			device_id: deviceId,
			did: deviceId,
			iid: deviceId,
			vehicle_id: `qishui-${deviceId}`,
			_timestamp: String(Math.floor(Date.now() / 1e3)),
			_nonce: String(randomBytes(2).readUInt16BE())
		}).toString();
	}
	function der(tag, ...values) {
		const value = Buffer.concat(values);
		const length = value.length < 128 ? Buffer.from([value.length]) : value.length < 256 ? Buffer.from([129, value.length]) : Buffer.from([
			130,
			value.length >> 8,
			value.length & 255
		]);
		return Buffer.concat([
			Buffer.from([tag]),
			length,
			value
		]);
	}
	function createQishuiGuard() {
		const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
		const subject = der(48, ...[
			[3, "bd-ticket-guard"],
			[11, ""],
			[10, ""]
		].map(([id, value]) => der(49, der(48, der(6, Buffer.from([
			85,
			4,
			Number(id)
		])), der(12, Buffer.from(String(value)))))));
		const info = der(48, der(2, Buffer.from([0])), subject, publicKey.export({
			type: "spki",
			format: "der"
		}), der(160));
		const pem = `-----BEGIN CERTIFICATE REQUEST-----\n${der(48, info, der(48, der(6, Buffer.from("2a8648ce3d040302", "hex"))), der(3, Buffer.from([0]), sign("sha256", info, privateKey))).toString("base64").match(/.{1,64}/g).join("\n")}\n-----END CERTIFICATE REQUEST-----\n`;
		return {
			guardKey: privateKey.export({
				type: "pkcs8",
				format: "pem"
			}).toString(),
			csr: Buffer.from(pem).toString("base64")
		};
	}
	function qishuiGuardHeaders(credential, path = "/me/info/") {
		for (const key of [
			"ticket",
			"guardKey",
			"guardCert",
			"guardTsSign"
		]) if (typeof credential[key] !== "string" || !credential[key] || credential[key].length > 16384) throw new Error("invalid guard credential");
		const key = createPrivateKey(credential.guardKey);
		if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new Error("invalid guard key");
		const timestamp = Math.floor(Date.now() / 1e3);
		const content = `ticket=${credential.ticket}&path=${QISHUI_PREFIX}${path}&timestamp=${timestamp}`;
		return {
			"access-token": credential.ticket,
			"bd-ticket-guard-version": "1",
			"bd-ticket-guard-client-cert": credential.guardCert,
			"bd-ticket-guard-client-data": Buffer.from(JSON.stringify({
				ts_sign: credential.guardTsSign,
				req_content: "ticket,path,timestamp",
				req_sign: sign("sha256", Buffer.from(content), key).toString("base64"),
				timestamp
			})).toString("base64")
		};
	}
	function readQishuiGuard(raw) {
		if (typeof raw !== "string" || !raw || raw.length > 65536) throw new Error("invalid guard response");
		const data = JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
		for (const key of [
			"ticket",
			"ts_sign",
			"client_cert"
		]) if (typeof data[key] !== "string" || !data[key] || data[key].length > 16384) throw new Error("invalid guard response");
		const cert = data.client_cert;
		return {
			ticket: data.ticket,
			guardTsSign: data.ts_sign,
			guardCert: cert.includes("-----BEGIN") ? Buffer.from(cert).toString("base64") : cert
		};
	}
	function qishuiCredentialExpiry(raw) {
		const value = Number(raw || 0);
		const expires = value > 0xe8d4a51000 ? value : value > 1e9 ? value * 1e3 : value > 0 ? Date.now() + value * 1e3 : Date.now() + 216e5;
		if (!Number.isFinite(expires) || expires <= Date.now()) throw new Error("invalid credential expiry");
		return new Date(expires);
	}
	module.exports = {
		isAccountId,
		isQishuiDeviceId,
		createQishuiDeviceId,
		QISHUI_UA,
		QISHUI_PREFIX,
		QISHUI_CLIENT_KEY,
		QISHUI_COMMON,
		qishuiParams,
		createQishuiGuard,
		qishuiGuardHeaders,
		readQishuiGuard,
		qishuiCredentialExpiry
	};
}));
//#endregion
//#region node_modules/qishui-music-api/src/client.cjs
var require_client = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { QISHUI_PREFIX: PREFIX, QISHUI_UA: UA, qishuiParams, qishuiGuardHeaders } = require_protocol();
	var QishuiError = class extends Error {
		constructor(code, message, upstreamCode, options) {
			super(message, options);
			this.code = code;
			this.upstreamCode = upstreamCode;
		}
	};
	const AUTH_CODES = [
		28001003,
		28001007,
		28001008,
		10007
	];
	const RETRYABLE_READS = /* @__PURE__ */ new Set([
		"/search/",
		"/playlist/detail/",
		"/media/mget/",
		"/media/mcheck/",
		"/artist/detail/",
		"/artist/tracks/",
		"/feed/mode/",
		"/feed/song-tab/"
	]);
	function checked(data) {
		if (!data || typeof data !== "object" || Array.isArray(data)) throw new QishuiError("invalid-response", "Invalid Qishui response");
		const code = Number(data.err_no ?? data.data?.error_code ?? 0);
		if (code) throw new QishuiError(AUTH_CODES.includes(code) ? "auth-required" : "unavailable", "Qishui rejected the request", String(code));
		return data;
	}
	const HOSTS = [
		"365yg.com",
		"douyinvod.com",
		"douyinscdn.com",
		"bytefcdn.com",
		"bytecdn.cn",
		"byteicdn.com",
		"ibytedtos.com",
		"pstatp.com",
		"snssdk.com",
		"bytedance.com",
		"bytetos.com",
		"volcvideo.com",
		"volccdn.com",
		"volces.com",
		"volcengineapi.com",
		"douyin.com",
		"qishui.com",
		"zijieapi.com",
		"zjcdn.com"
	];
	function mediaUrl(raw) {
		let url;
		try {
			url = new URL(raw);
		} catch {
			throw new QishuiError("invalid-response", "Invalid Qishui media URL");
		}
		if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443" || !HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) throw new QishuiError("invalid-response", "Untrusted Qishui media host");
		return url.href;
	}
	function mediaHost(raw) {
		try {
			return new URL(raw).hostname || "unknown host";
		} catch {
			return "invalid URL";
		}
	}
	function createClient({ sessions, fetch: fetcher = globalThis.fetch, log = console.info, warn = console.warn }) {
		let tokenEntry;
		async function http(url, { body, headers = {}, form = false } = {}) {
			let response;
			try {
				response = await fetcher(url, {
					method: body === void 0 ? "GET" : "POST",
					headers: {
						"user-agent": UA,
						...body === void 0 ? {} : { "content-type": form ? "application/x-www-form-urlencoded" : "application/json" },
						...headers
					},
					...body === void 0 ? {} : { body: form ? new URLSearchParams(body).toString() : JSON.stringify(body) },
					redirect: "error",
					signal: AbortSignal.timeout(25e3)
				});
			} catch (cause) {
				throw new QishuiError("network", "Qishui service could not be reached", void 0, { cause });
			}
			if (!response.ok) throw new QishuiError(response.status === 429 ? "unavailable" : [401, 403].includes(response.status) ? "auth-required" : "network", `Qishui HTTP ${response.status}`);
			try {
				return {
					data: checked(await response.json()),
					headers: response.headers
				};
			} catch (error) {
				if (error instanceof QishuiError) throw error;
				throw new QishuiError("invalid-response", "Qishui response is not JSON", void 0, { cause: error });
			}
		}
		const query = (path, extras = {}, deviceId = sessions.deviceId) => {
			const values = new URLSearchParams(qishuiParams(deviceId));
			Object.entries(extras).forEach(([key, value]) => values.set(key, String(value)));
			return `${path}?${values}`;
		};
		const clientToken = () => {
			if (!tokenEntry) {
				const entry = {};
				entry.task = http(query(`https://open.qishui.com${PREFIX}/client/token/get/`, { trigger_type: "cold_start" })).then(({ data }) => {
					if (typeof data.client_token !== "string" || !data.client_token) throw new QishuiError("invalid-response", "Client token is missing");
					return data.client_token;
				}).catch((error) => {
					if (tokenEntry === entry) tokenEntry = void 0;
					throw error;
				});
				tokenEntry = entry;
			}
			return tokenEntry;
		};
		async function platform(path, body = {}, credential) {
			if (credential === true) {
				credential = sessions.get();
				if (!credential) throw new QishuiError("auth-required", "Sign in to Qishui first");
			}
			const account = credential || sessions.get();
			const revision = sessions.revision;
			const request = async (headers) => {
				const { data } = await http(query(`https://open.douyin.com${PREFIX}${path}`, {}, account?.deviceId), {
					body: {
						...body,
						common_params: { ...account?.userId ? { user_id: account.userId } : {} }
					},
					headers
				});
				if (!data.data || typeof data.data !== "object") throw new QishuiError("invalid-response", "Qishui data is missing");
				return data.data;
			};
			if (credential) return request(qishuiGuardHeaders(credential, path));
			let token = clientToken();
			for (let attempt = 0;; attempt++) {
				const headers = { "access-token": await token.task };
				if (attempt && revision !== sessions.revision) throw new QishuiError("unavailable", "Qishui account changed during the request");
				try {
					return await request(headers);
				} catch (error) {
					if (!(error instanceof QishuiError) || error.upstreamCode !== "28001008") throw error;
					if (tokenEntry === token) tokenEntry = void 0;
					if (attempt || !RETRYABLE_READS.has(path)) throw error;
					token = tokenEntry || (token.replacement ||= clientToken());
				}
			}
		}
		async function command(path, body = {}) {
			const credential = sessions.get();
			if (!credential) throw new QishuiError("auth-required", "Sign in to Qishui first");
			const { data } = await http(query(`https://open.douyin.com${PREFIX}${path}`, {}, credential.deviceId), {
				body: {
					...body,
					common_params: { ...credential.userId ? { user_id: credential.userId } : {} }
				},
				headers: qishuiGuardHeaders(credential, path)
			});
			return data.data && typeof data.data === "object" ? data.data : {};
		}
		return {
			http,
			query,
			platform,
			command,
			sessions,
			log,
			warn
		};
	}
	module.exports = {
		createClient,
		QishuiError,
		mediaUrl,
		mediaHost
	};
}));
//#endregion
//#region node_modules/qishui-music-api/src/auth.cjs
var require_auth = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const crypto = require("node:crypto");
	const { QISHUI_PREFIX: PREFIX, QISHUI_CLIENT_KEY: CLIENT_KEY, createQishuiGuard, readQishuiGuard, qishuiCredentialExpiry } = require_protocol();
	const { QishuiError } = require_client();
	const { isAccountId } = require_protocol();
	const qrParams = () => ({
		aid: "1128",
		client_key: CLIENT_KEY,
		scope: "user_info,luna.openapi.platform.interaction,luna.openapi.platform.me_tab,luna.commerce.openapi_platform.vip_info",
		state: "",
		next: "",
		jump_type: "native",
		optional_scope_check: "",
		optional_scope_uncheck: "",
		customize_params: "{\"source\":\"pc_auth\",\"not_skip_confirm\":\"true\"}",
		source_from: "native",
		device_platform: "android",
		app_identity: crypto.createHash("md5").update("com.luna.music.car").digest("hex"),
		signature: "cf9024ea72d9c71813238b13ea107a3d"
	});
	function createAuth(client, { log = console.info, onSignOut = () => {} } = {}) {
		const pending = /* @__PURE__ */ new Map();
		let generation = 0;
		let refreshing;
		const { http, query, platform, sessions } = client;
		const clean = () => {
			for (const [key, value] of pending) if (value.expires <= Date.now()) pending.delete(key);
		};
		const step = async (stage, run) => {
			try {
				return await run();
			} catch (error) {
				const failure = error instanceof QishuiError ? error : new QishuiError("invalid-response", "Qishui sign-in response could not be read", void 0, { cause: error });
				failure.stage ||= stage;
				throw failure;
			}
		};
		const getUser = (credential) => step("account", async () => {
			const { my_info: user } = await platform("/me/info/", {}, credential);
			if (!isAccountId(user?.id)) throw new QishuiError("invalid-response", "Qishui did not identify the account");
			return {
				id: String(user.id),
				nickname: String(user.nickname || ""),
				avatar: user.medium_avatar_url || user.avatar_url || user.thumb_avatar_url,
				isVip: user.is_vip === true
			};
		});
		async function ticket(access, guard, deviceId) {
			if (!access.access_code) throw new QishuiError("invalid-response", "Access code is missing");
			const response = await http(`https://open-client.douyin.com/passport/open/get_access_ticket/?${new URLSearchParams({
				aid: "1128",
				client_key: CLIENT_KEY,
				device_platform: "android"
			})}`, {
				body: {
					access_code: access.access_code,
					open_id: String(access.open_id || access.open_uid || "")
				},
				form: true,
				headers: {
					"bd-ticket-guard-version": "1",
					...guard.csr ? { "bd-ticket-guard-client-csr": guard.csr } : { "bd-ticket-guard-client-cert": guard.guardCert }
				}
			});
			return {
				deviceId,
				guardKey: guard.guardKey,
				...readQishuiGuard(response.headers.get("bd-ticket-guard-server-data")),
				accessCode: access.access_code,
				openId: String(access.open_id || access.open_uid || ""),
				expiresAt: qishuiCredentialExpiry(access.expires_time).getTime()
			};
		}
		async function renew() {
			const old = sessions.get();
			if (!old) return null;
			const revision = sessions.revision;
			const signOut = () => {
				if (revision !== sessions.revision) return;
				sessions.clear();
				onSignOut();
				log("[Qishui] Stored account was rejected; signed out");
			};
			try {
				let candidate = old;
				if (old.expiresAt < Date.now() + 36e5) {
					const result = await http(query(`https://open.qishui.com${PREFIX}/access/code/refresh/`, { access_code: old.accessCode }, old.deviceId));
					const access = result.data.data || result.data;
					candidate = await ticket({
						...access,
						open_id: access.open_id || access.open_uid || old.openId
					}, old, old.deviceId);
				}
				const user = await getUser(candidate);
				if (user.id !== old.userId) {
					signOut();
					throw new QishuiError("auth-required", "Qishui account identity changed");
				}
				if (revision !== sessions.revision) return null;
				sessions.set({
					...candidate,
					userId: user.id,
					user
				});
				return user;
			} catch (error) {
				if (error instanceof QishuiError && error.code === "auth-required" && error.upstreamCode) signOut();
				throw error;
			}
		}
		return {
			async start() {
				clean();
				pending.clear();
				const mine = ++generation;
				const data = (await http(`https://open.douyin.com/oauth/get_qrcode/?${new URLSearchParams(qrParams())}`)).data.data;
				if (!data?.token || !data.qrcode) throw new QishuiError("invalid-response", "QR code is missing");
				if (mine !== generation) throw new QishuiError("unavailable", "Sign-in was cancelled");
				const key = crypto.randomBytes(16).toString("hex");
				pending.set(key, {
					token: data.token,
					qr: `data:image/png;base64,${data.qrcode}`,
					expires: Date.now() + 3e5
				});
				log("[Qishui] Sign-in QR created");
				return { key };
			},
			qr(key) {
				clean();
				const value = pending.get(key);
				if (!value) throw new QishuiError("unavailable", "QR session expired");
				return { imageUrl: value.qr };
			},
			async check(key) {
				clean();
				const value = pending.get(key);
				if (!value) return { state: "expired" };
				if (value.task) return value.task;
				const revision = sessions.revision;
				const run = async () => {
					const data = (await http(`https://open.douyin.com/oauth/check_qrcode/?${new URLSearchParams({
						...qrParams(),
						token: value.token,
						timestamp: String(Date.now())
					})}`)).data.data;
					if (!data || ![
						"new",
						"scanned",
						"confirmed",
						"expired",
						"refused"
					].includes(data.status)) throw new QishuiError("invalid-response", "Invalid QR status");
					if (data.status !== "confirmed") {
						if (["expired", "refused"].includes(data.status)) pending.delete(key);
						return data.status === "refused" ? {
							state: "error",
							failure: { case: "refused" }
						} : { state: data.status === "new" ? "waiting" : data.status };
					}
					const code = data.code || data.auth_code;
					if (!code) throw new QishuiError("invalid-response", "QR authorization code is missing");
					const access = await step("access-code", () => http(query(`https://open.qishui.com${PREFIX}/access/code/get/`, { auth_code: code })));
					const credential = await step("ticket", () => ticket(access.data.data || access.data, createQishuiGuard(), sessions.deviceId));
					const user = await getUser(credential);
					if (pending.get(key) !== value || sessions.revision !== revision) return { state: "expired" };
					sessions.set({
						...credential,
						userId: user.id,
						user
					});
					pending.delete(key);
					log("[Qishui] Sign-in confirmed; account stored");
					return { state: "confirmed" };
				};
				value.task = run().finally(() => {
					value.task = void 0;
				});
				return value.task;
			},
			cancel(key) {
				pending.delete(key);
			},
			logout() {
				generation++;
				pending.clear();
				sessions.clear();
				log("[Qishui] Signed out");
			},
			status() {
				if (!refreshing) refreshing = renew().finally(() => {
					refreshing = void 0;
				});
				return refreshing;
			}
		};
	}
	module.exports = { createAuth };
}));
//#endregion
//#region node_modules/qishui-music-api/src/catalog.cjs
var require_catalog = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { randomUUID } = require("node:crypto");
	const { QishuiError } = require_client();
	const array = (value, field) => {
		if (!Array.isArray(value)) throw new QishuiError("invalid-response", `Qishui ${field} is missing`);
		return value;
	};
	const publicTrack = (raw) => {
		const track = raw?.track_entity || raw?.entity?.media?.track_entity || raw?.entity?.track || raw?.track || raw;
		if (!track?.base_info?.id && !track?.id) throw new QishuiError("invalid-response", "Qishui track identity is missing");
		return {
			id: String(track.base_info?.id || track.id),
			base_info: track.base_info,
			related_info: track.related_info,
			display_info: track.display_info,
			commerce_info: track.commerce_info
		};
	};
	async function search(platform, query, type, limit, offset) {
		const items = [];
		const searchId = randomUUID();
		let cursor = offset;
		let more = false;
		while (items.length < limit) {
			const data = await platform("/search/", {
				q: query,
				cursor: String(cursor),
				search_id: searchId,
				from_search_id: searchId,
				search_method: "input",
				search_type: type,
				search_scene: "normal",
				scene_name: "search",
				ab_param: "",
				last_viewed_media: {}
			});
			const groups = array(data.result_groups, "search groups");
			const group = groups.find((value) => value.id === `${type}s`) || groups[0];
			if (!group) break;
			const batch = array(group.data, "search items").map((value) => value.entity?.[type]).filter(Boolean);
			const remaining = limit - items.length;
			items.push(...batch.slice(0, remaining));
			more = batch.length > remaining || group.has_more === true;
			if (!batch.length || !more || items.length === limit) break;
			const next = Number(group.next_cursor);
			if (!Number.isSafeInteger(next) || next <= cursor) throw new QishuiError("invalid-response", "Search cursor did not advance");
			cursor = next;
		}
		return {
			items: type === "track" ? items.map(publicTrack) : items,
			hasMore: more && items.length > 0,
			nextOffset: offset + items.length
		};
	}
	async function playlistPage(platform, id, ownerId, limit, offset, marks) {
		let lineage = { cursor: "0" };
		let consumed = 0;
		for (const [position, mark] of marks?.positions || []) if (position <= offset && position > consumed) {
			consumed = position;
			lineage = mark;
		}
		let cursor = lineage.cursor;
		const seen = /* @__PURE__ */ new Set();
		for (let ancestor = lineage; ancestor; ancestor = ancestor.previous) seen.add(ancestor.cursor);
		const items = [];
		let collection = consumed ? marks.collection : void 0;
		let hasMore = false;
		let pages = 0;
		while (items.length < limit && pages < 500) {
			pages++;
			seen.add(cursor);
			const data = await platform("/playlist/detail/", {
				playlist_id: id,
				owner_id: ownerId || "",
				count: 100,
				cursor,
				type: null
			});
			collection ||= data.playlist;
			if (marks && cursor === "0") marks.collection = data.playlist;
			const batch = array(data.media_entities, "playlist tracks");
			const start = Math.max(0, offset - consumed);
			const remaining = limit - items.length;
			items.push(...batch.slice(start, start + remaining).map(publicTrack));
			consumed += batch.length;
			const next = String(data.next_cursor ?? "");
			const upstreamMore = data.has_more === true;
			hasMore = consumed > offset + items.length || upstreamMore;
			if (upstreamMore && seen.has(next)) throw new QishuiError("invalid-response", "Playlist cursor did not advance");
			if (marks && upstreamMore && batch.length && next) {
				lineage = {
					cursor: next,
					previous: lineage
				};
				marks.positions.set(consumed, lineage);
			}
			if (!upstreamMore || items.length === limit) break;
			if (!batch.length || !next || seen.has(next)) throw new QishuiError("invalid-response", "Playlist cursor did not advance");
			cursor = next;
		}
		if (pages >= 500 && items.length < limit && hasMore) throw new QishuiError("invalid-response", "Playlist page limit reached");
		return {
			items,
			collection,
			hasMore: hasMore && items.length > 0,
			nextOffset: offset + items.length
		};
	}
	const CURSOR_TTL_MS = 3e5;
	const CURSOR_PLAYLISTS = 32;
	function createPlaylistCursors(sessions, now = Date.now) {
		const entries = /* @__PURE__ */ new Map();
		let account = null;
		const keyOf = (id, ownerId) => `${id}:${ownerId || ""}`;
		return {
			get(id, ownerId) {
				const user = sessions?.get()?.userId || "";
				if (user !== account) {
					entries.clear();
					account = user;
				}
				const key = keyOf(id, ownerId);
				let entry = entries.get(key);
				if (entry && now() - entry.at > CURSOR_TTL_MS) entry = void 0;
				entries.delete(key);
				entry ||= {
					at: now(),
					positions: /* @__PURE__ */ new Map(),
					collection: void 0
				};
				entries.set(key, entry);
				while (entries.size > CURSOR_PLAYLISTS) entries.delete(entries.keys().next().value);
				return entry;
			},
			forget(id) {
				for (const key of [...entries.keys()]) if (id == null || key.startsWith(`${id}:`)) entries.delete(key);
			}
		};
	}
	// Folia 存档版 1.0.2 补丁：/media/mget/ 的歌曲记录不再带 player_info（2026-12 起），/search/ 对同一首歌仍然带。
	// 记录里没有它时，用这首歌自己的歌名和歌手搜一次，按同一个 id 取回 player_info 补上。思路和做法来自
	// https://github.com/3027375259-prog/folia-qishui-fix（MIT License, Copyright (c) 2026 3027375259-prog）。
	// 按歌曲 id 和账号记 30 分钟，不超过地址的有效期；地址已经全过期的不记。搜索出错就换下一种搜法，都不行时照原样报没有播放信息。
	const recoveredPlayers = /* @__PURE__ */ new Map();
	const RECOVERED_PLAYERS = 500;
	function createCatalog({ platform, sessions }, { now } = {}) {
		const cursors = createPlaylistCursors(sessions, now);
		return {
			forgetPlaylist: (id) => cursors.forget(id),
			search: ({ query, limit, offset }) => search(platform, query, "track", limit, offset),
			search_playlists: ({ query, limit, offset }) => search(platform, query, "playlist", limit, offset),
			async track(id) {
				const data = await platform("/media/mget/", {
					media_list: [{
						id,
						type: "track"
					}],
					card_context: {}
				});
				const media = array(data.media_list, "media list").find((item) => String(item.media_id || item.track_entity?.base_info?.id) === id);
				if (!media?.track_entity) throw new QishuiError("not-playable", "Qishui did not return the track");
				return media.track_entity;
			},
			async withPlayer(id) {
				const entity = await this.track(id);
				if (entity.player_info) return entity;
				const user = sessions?.get?.()?.userId || null;
				const cached = recoveredPlayers.get(id);
				if (cached && cached.user === user && cached.until > Date.now()) return {
					...entity,
					player_info: cached.player
				};
				const base = entity.base_info || {};
				const names = [...entity.related_info?.artist_links || [], ...base.song_maker_team?.composers || []].map((artist) => artist?.name).filter(Boolean);
				const queries = [...new Set([[base.name, ...new Set(names)].filter(Boolean).join(" "), base.name].filter(Boolean))];
				for (const query of queries) {
					const searchId = randomUUID();
					let cursor = "0";
					for (let page = 0; page < 3; page++) {
						let data;
						try {
							data = await platform("/search/", {
								q: query,
								cursor,
								search_id: searchId,
								from_search_id: searchId,
								search_method: "input",
								search_type: "track",
								search_scene: "normal",
								scene_name: "search",
								ab_param: "",
								last_viewed_media: {}
							});
						} catch {
							break;
						}
						const groups = Array.isArray(data?.result_groups) ? data.result_groups : [];
						const group = groups.find((value) => value.id === "tracks") || groups[0];
						for (const row of Array.isArray(group?.data) ? group.data : []) {
							const track = row?.entity?.track;
							if (!track?.player_info || String(track.base_info?.id || track.id) !== id) continue;
							const stamps = Object.values(track.player_info).map((variant) => Number(variant?.video_model_info?.expire_at) * 1e3).filter((value) => value > 0);
							const live = stamps.filter((value) => value > Date.now());
							recoveredPlayers.delete(id);
							if (!stamps.length || live.length) recoveredPlayers.set(id, {
								user,
								player: track.player_info,
								until: Math.min(Date.now() + 18e5, live.length ? Math.min(...live) : Infinity)
							});
							while (recoveredPlayers.size > RECOVERED_PLAYERS) recoveredPlayers.delete(recoveredPlayers.keys().next().value);
							return {
								...entity,
								player_info: track.player_info
							};
						}
						const next = Number(group?.next_cursor);
						if (!group || group.has_more !== true || !Number.isSafeInteger(next) || next <= Number(cursor)) break;
						cursor = String(next);
					}
				}
				return entity;
			},
			async playlist_tracks({ id, ownerId, limit, offset }) {
				try {
					return await playlistPage(platform, id, ownerId, limit, offset, cursors.get(id, ownerId));
				} catch (error) {
					cursors.forget(id);
					throw error;
				}
			},
			async user_playlists({ limit, offset }) {
				const items = [];
				for (const [path, field, owned] of [[
					"/me/playlist/",
					"playlists",
					true
				], [
					"/me/collection/mixed/",
					"mixed_collections",
					false
				]]) {
					let cursor = "";
					const seen = /* @__PURE__ */ new Set();
					for (let page = 0; page < 500; page++) {
						seen.add(cursor);
						const data = await platform(path, {
							count: 100,
							cursor,
							item_types: ["playlist"]
						}, true);
						const rows = data[field] ?? (path === "/me/playlist/" ? data.playlist_list : void 0);
						for (const row of array(rows, field)) {
							const playlist = row.playlist || row;
							if (playlist.base_info?.id) items.push({
								...playlist,
								isOwned: owned
							});
						}
						if (!data.has_more) break;
						const next = String(data.next_cursor ?? "");
						if (!next || seen.has(next) || !rows.length || page === 499) throw new QishuiError("invalid-response", "Account playlist cursor did not advance");
						cursor = next;
					}
				}
				const unique = [...new Map(items.map((item) => [String(item.base_info.id), item])).values()];
				return {
					items: unique.slice(offset, offset + limit),
					total: unique.length,
					nextOffset: offset + Math.min(limit, Math.max(0, unique.length - offset)),
					hasMore: offset + limit < unique.length
				};
			},
			async artist_detail({ id }) {
				return (await platform("/artist/detail/", { artist_id: id })).artist_info;
			},
			async artist_songs({ id, limit, offset }) {
				const data = await platform("/artist/tracks/", {
					artist_id: id,
					count: 50,
					cursor: "0"
				});
				const tracks = array(data.tracks, "artist tracks").map(publicTrack);
				return {
					items: tracks.slice(offset, offset + limit),
					total: tracks.length,
					nextOffset: Math.min(offset + limit, tracks.length),
					hasMore: offset + limit < tracks.length
				};
			}
		};
	}
	module.exports = {
		createCatalog,
		publicTrack,
		search,
		playlistPage
	};
}));
//#endregion
//#region node_modules/qishui-music-api/src/feed.cjs
var require_feed = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { publicTrack } = require_catalog();
	const { QishuiError } = require_client();
	function createFeed({ platform }) {
		const queues = /* @__PURE__ */ new Map();
		let total = 0;
		let generation = 0;
		const activeKeys = /* @__PURE__ */ new Map();
		let pending = Promise.resolve();
		return {
			clear() {
				generation++;
				queues.clear();
				activeKeys.clear();
				total = 0;
			},
			async modes() {
				const data = await platform("/feed/mode/");
				if (!Array.isArray(data.feed_mode_block)) throw new QishuiError("invalid-response", "Qishui feed modes are missing");
				return data.feed_mode_block.flatMap((block) => (block.feed_mode || []).flatMap((item) => {
					const mode = item.entity?.feed_mode;
					const id = mode?.scene_mode?.scene_mode_id;
					return id == null ? [] : [{
						id: String(id),
						name: String(mode.text || ""),
						group: String(block.title || ""),
						coverUrl: mode.url_info
					}];
				}));
			},
			songs(options = {}) {
				const mine = generation;
				const run = async () => {
					if (mine !== generation) throw new QishuiError("unavailable", "Qishui account changed");
					const { scene, preference, queue = "fm", first = false, count = 20 } = options;
					if (preference != null && (typeof preference !== "string" || !/^[a-z][a-z_]{0,31}$/.test(preference))) throw new QishuiError("invalid-response", "Invalid preference");
					if (scene != null && preference) throw new QishuiError("invalid-response", "Scene and preference are mutually exclusive");
					if (scene != null && (!/^\d+$/.test(String(scene)) || !Number.isSafeInteger(Number(scene)))) throw new QishuiError("invalid-response", "Invalid scene");
					const key = `${queue}:${scene ?? preference ?? "default"}`;
					if (queues.size > 100) queues.clear();
					const previous = queues.get(key);
					const state = first || !previous || activeKeys.get(queue) !== key ? {
						count: 0,
						selectedAt: Date.now()
					} : previous;
					const data = await platform("/feed/song-tab/", {
						played_media: [],
						is_first_request: state.count === 0,
						with_client_cache: state.count !== 0,
						is_did_first_request: false,
						count,
						feed_preference: {
							scene_mode_id: scene == null ? null : Number(scene),
							scene_mode_select_time: scene == null ? null : state.selectedAt,
							preference_mode: preference || null,
							total_request_count: ++total,
							preference_mode_request_count: state.count + 1,
							current_mode_request_count: state.count + 1
						}
					});
					if (!Array.isArray(data.items)) throw new QishuiError("invalid-response", "Qishui feed items are missing");
					if (mine !== generation) throw new QishuiError("unavailable", "Qishui account changed");
					activeKeys.set(queue, key);
					state.count++;
					queues.set(key, state);
					return {
						items: data.items.filter((item) => !item.type || item.type === "track").map(publicTrack),
						hasMore: data.has_more === true
					};
				};
				const result = pending.then(run, run);
				pending = result.catch(() => {});
				return result;
			}
		};
	}
	module.exports = { createFeed };
}));
//#endregion
//#region node_modules/qishui-music-api/src/library.cjs
var require_library = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { QishuiError } = require_client();
	const { publicTrack } = require_catalog();
	const MAX_BATCH = 100;
	const PAGE_SIZE = 100;
	const PAGE_LIMIT = 500;
	const mediaId = (value) => {
		if (typeof value !== "string" || !/^\d{1,30}$/.test(value)) throw new QishuiError("invalid-response", "Invalid Qishui media ID");
		return value;
	};
	const mediaIds = (value) => {
		if (!Array.isArray(value) || value.length === 0) throw new QishuiError("invalid-response", "Qishui media IDs are required");
		if (value.length > MAX_BATCH) throw new QishuiError("unsupported", `Select at most ${MAX_BATCH} tracks per operation`);
		return [...new Set(value.map(mediaId))];
	};
	const trackRef = (id) => ({
		id,
		type: "track"
	});
	const page = (items, hasMore, nextOffset) => ({
		items,
		hasMore,
		nextOffset
	});
	const boolean = (value) => {
		if (typeof value !== "boolean") throw new QishuiError("invalid-response", "Invalid Qishui boolean");
		return value;
	};
	const requiredList = (data, fields, label) => {
		const rows = fields.map((field) => data?.[field]).find(Array.isArray);
		if (!rows) throw new QishuiError("invalid-response", `Qishui ${label} is missing`);
		return rows;
	};
	async function likedPlaylist(platform) {
		let cursor = "";
		const seen = /* @__PURE__ */ new Set();
		for (let count = 0; count < 20; count++) {
			seen.add(cursor);
			const data = await platform("/me/playlist/", {
				count: PAGE_SIZE,
				cursor
			}, true);
			const rows = requiredList(data, ["playlists", "playlist_list"], "account playlists");
			for (const row of rows) {
				const base = (row?.playlist || row || {}).base_info || {};
				if (Number(base.type) === 1 && base.id) return {
					id: String(base.id),
					ownerId: String(base.owner_id || "")
				};
			}
			if (data.has_more !== true) return null;
			const next = String(data.next_cursor ?? "");
			if (!next || seen.has(next)) throw new QishuiError("invalid-response", "Account playlist cursor did not advance");
			cursor = next;
		}
		throw new QishuiError("invalid-response", "Account playlist page limit reached");
	}
	async function likedSongs(platform) {
		const liked = await likedPlaylist(platform);
		if (!liked) throw new QishuiError("invalid-response", "Qishui liked playlist was not found");
		const ids = /* @__PURE__ */ new Set();
		let cursor = "";
		let whole = false;
		const seen = /* @__PURE__ */ new Set();
		for (let count = 0; count < PAGE_LIMIT; count++) {
			seen.add(cursor);
			const data = await platform("/playlist/detail/", {
				playlist_id: liked.id,
				owner_id: liked.ownerId,
				count: PAGE_SIZE,
				cursor,
				type: 1
			});
			const media = requiredList(data, ["media_entities", "media_list"], "liked playlist tracks");
			for (const item of media) {
				const id = publicTrack(item).id;
				if (id) ids.add(id);
			}
			if (data.has_more !== true) {
				whole = true;
				break;
			}
			const next = String(data.next_cursor ?? "");
			if (!next || seen.has(next)) throw new QishuiError("invalid-response", "Liked playlist cursor did not advance");
			cursor = next;
		}
		return {
			ids: [...ids],
			whole,
			total: ids.size
		};
	}
	async function recentPlayed(platform, limit, offset) {
		const items = [];
		let cursor = "";
		let consumed = 0;
		let hasMore = false;
		for (let count = 0; count < PAGE_LIMIT; count++) {
			const data = await platform("/me/recent-played/", {
				count: PAGE_SIZE,
				cursor,
				media_type: "track",
				scene: "me_tab"
			}, true);
			if (!Array.isArray(data.media) && data.has_more === true) throw new QishuiError("invalid-response", "Qishui recent tracks are missing");
			const rows = Array.isArray(data.media) ? data.media : [];
			for (const row of rows) {
				const media = row?.media;
				if (!media?.track_entity) continue;
				const track = publicTrack(media);
				const rawPlayedAt = Number(row.play_start_timestamp);
				const playedAt = rawPlayedAt > 0xe8d4a51000 ? rawPlayedAt : rawPlayedAt * 1e3;
				if (consumed >= offset && items.length < limit) items.push({
					...track,
					...Number.isFinite(playedAt) && playedAt > 0 ? { playedAt } : {}
				});
				consumed++;
			}
			const upstreamMore = data.has_more === true;
			hasMore = consumed > offset + items.length || upstreamMore;
			if (!upstreamMore || items.length >= limit) break;
			const next = String(data.next_cursor ?? "");
			if (!next || next === cursor) throw new QishuiError("invalid-response", "Recent-played cursor did not advance");
			cursor = next;
		}
		return page(items, hasMore && items.length > 0, offset + items.length);
	}
	async function checkTracks(platform, ids) {
		const data = await platform("/media/mcheck/", { media_list: ids.map(trackRef) });
		return { statuses: (Array.isArray(data.media_status_list) ? data.media_status_list : []).map((row) => ({
			id: String(row.id ?? ""),
			riskResult: Number(row.risk_info?.risk_result ?? -1),
			status: Number(row.risk_info?.status ?? 0)
		})) };
	}
	function createLibrary(client) {
		const { platform, command } = client;
		return {
			likedSongs: () => likedSongs(platform),
			recentPlayed: ({ limit = 30, offset = 0 }) => recentPlayed(platform, limit, offset),
			async checkTracks({ ids }) {
				return checkTracks(platform, mediaIds(ids));
			},
			async likeSong({ id, liked }) {
				const trackId = mediaId(id);
				if (boolean(liked)) await command("/media/collect/", {
					media: [trackRef(trackId)],
					scene: "",
					collect_action: 1
				});
				else await command("/media/cancel/collect/", { media: [trackRef(trackId)] });
			},
			async editPlaylist({ operation, id, ids }) {
				const playlistId = mediaId(id);
				const tracks = mediaIds(ids);
				const path = operation === "add" ? "/playlist/append/" : "/playlist/delete/";
				if (operation !== "add" && operation !== "remove") throw new QishuiError("unsupported", "Unsupported playlist operation");
				await command(path, {
					playlist_id: playlistId,
					media: tracks.map(trackRef)
				});
			},
			async dislikeSong({ id, disliked }) {
				const trackId = mediaId(id);
				await command("/dislike/", {
					item_id: trackId,
					author_ids: [],
					dislike_item_type: "track",
					action_type: boolean(disliked) ? 0 : 1
				});
			}
		};
	}
	module.exports = {
		createLibrary,
		likedPlaylist,
		likedSongs,
		recentPlayed,
		checkTracks
	};
}));
//#endregion
//#region node_modules/qishui-music-api/src/playback.cjs
var require_playback = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { QishuiError, mediaUrl, mediaHost } = require_client();
	const levels = {
		medium: "standard",
		higher: "high",
		highest: "high",
		lossless: "lossless",
		hi_res: "hires"
	};
	const rank = (value) => [
		"standard",
		"high",
		"lossless",
		"hires"
	].indexOf(value);
	const encrypted = (item) => Boolean(item.encrypt_info?.encrypt || item.encrypt_info?.spade_a || item.PlayAuth || Number(item.Encrypt || 0));
	async function resolveAudio(client, track, requested) {
		const player = track.player_info;
		if (!player) throw new QishuiError("not-playable", "Qishui returned no player information");
		const refused = /* @__PURE__ */ new Set();
		const trusted = (raw) => {
			try {
				return mediaUrl(raw);
			} catch {
				refused.add(mediaHost(raw));
				return null;
			}
		};
		const report = () => {
			if (refused.size) (client.warn || console.warn)(`[Qishui] Skipped untrusted media hosts: ${[...refused].join(", ")}`);
		};
		for (const variant of ["full", "preview"]) {
			const info = player[variant]?.video_model_info;
			if (!info) continue;
			const candidates = [];
			let skipped = false;
			const add = (raw, quality, bitrate) => {
				const url = trusted(raw);
				if (url) candidates.push({
					url,
					quality: levels[quality] || "standard",
					bitrate: Number(bitrate || 0)
				});
				else skipped = true;
			};
			if (info.video_model) {
				let model;
				try {
					model = typeof info.video_model === "string" ? JSON.parse(info.video_model) : info.video_model;
				} catch {
					throw new QishuiError("invalid-response", "Invalid Qishui player model");
				}
				for (const item of model.video_list || []) {
					if (encrypted(item) || !item.main_url) continue;
					add(item.main_url, item.video_meta?.quality, item.video_meta?.bitrate);
				}
			}
			if (!candidates.length && info.url_player_info) {
				const playInfo = trusted(info.url_player_info);
				if (playInfo) {
					const { data } = await client.http(playInfo);
					const list = data.Result?.Data?.PlayInfoList || data.data?.PlayInfoList || data.PlayInfoList;
					if (!Array.isArray(list)) throw new QishuiError("invalid-response", "Qishui PlayInfoList is missing");
					for (const item of list) {
						if (encrypted(item) || !item.MainPlayUrl) continue;
						add(item.MainPlayUrl, item.Quality, item.Bitrate);
					}
				} else skipped = true;
			}
			if (!candidates.length) {
				if (skipped) {
					report();
					throw new QishuiError("invalid-response", "Untrusted Qishui media host");
				}
				continue;
			}
			report();
			const allowed = candidates.filter((item) => rank(item.quality) <= rank(requested));
			const source = (allowed.length ? allowed : candidates).sort((a, b) => rank(b.quality) - rank(a.quality) || b.bitrate - a.bitrate)[0];
			(client.log || console.info)(`[Qishui] Plaintext audio issued: quality=${source.quality} preview=${variant === "preview"}`);
			const clipStartMs = variant === "preview" ? Number(player.preview?.duration?.start_ms) : 0;
			return {
				url: source.url,
				quality: source.quality,
				fetchedAt: Date.now(),
				...Number(info.expire_at) > Date.now() / 1e3 ? { expiresAt: Number(info.expire_at) * 1e3 } : {},
				preview: variant === "preview",
				...Number.isFinite(clipStartMs) && clipStartMs > 0 ? { clipStartMs } : {}
			};
		}
		throw new QishuiError("unsupported", "Qishui returned protected audio only; decryption is disabled");
	}
	module.exports = {
		resolveAudio,
		encrypted
	};
}));
//#endregion
//#region node_modules/qishui-music-api/src/api.cjs
var require_api = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { isAccountId, isQishuiDeviceId } = require_protocol();
	const { createClient, QishuiError } = require_client();
	const { createAuth } = require_auth();
	const { createCatalog, publicTrack } = require_catalog();
	const { createFeed } = require_feed();
	const { createLibrary } = require_library();
	const { resolveAudio } = require_playback();
	const QISHUI_OPERATIONS = Object.freeze([
		"login_status",
		"logout",
		"login_qr_key",
		"login_qr_create",
		"login_qr_check",
		"login_qr_cancel",
		"search",
		"search_playlists",
		"song_detail",
		"audio",
		"lyrics",
		"user_playlists",
		"playlist_detail",
		"playlist_tracks",
		"artist_detail",
		"artist_songs",
		"feed",
		"feed_modes",
		"liked_songs",
		"like_song",
		"playlist_add_tracks",
		"playlist_remove_tracks",
		"recent_played",
		"check_tracks",
		"dislike_song"
	]);
	const idOf = (value) => {
		if (typeof value !== "string" || !/^\d{1,30}$/.test(value)) throw new QishuiError("invalid-response", "Invalid Qishui media ID");
		return value;
	};
	function createQishuiApi(options) {
		const { sessions, deviceId = sessions?.deviceId } = options;
		if (!isQishuiDeviceId(deviceId) || sessions?.deviceId !== deviceId || ![
			"get",
			"set",
			"clear"
		].every((method) => typeof sessions[method] === "function")) throw new TypeError("A valid device ID and session repository are required");
		const log = typeof options.log === "function" ? options.log : console.info;
		const warn = typeof options.warn === "function" ? options.warn : typeof options.log === "function" ? options.log : console.warn;
		const client = createClient({
			sessions,
			fetch: options.fetch,
			log,
			warn
		});
		const catalog = createCatalog(client);
		const feed = createFeed(client);
		const auth = createAuth(client, {
			log,
			onSignOut: () => feed.clear()
		});
		const library = createLibrary(client);
		const nowUser = () => sessions.get()?.userId || null;
		return { async request(operation, raw = {}) {
			try {
				if (!QISHUI_OPERATIONS.includes(operation)) throw new QishuiError("unsupported", "Unsupported Qishui operation");
				if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new QishuiError("invalid-response", "Invalid Qishui parameters");
				const limit = Math.min(raw.limit ?? 30, 100);
				const offset = raw.offset ?? 0;
				if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(offset) || offset < 0 || offset > 5e4) throw new QishuiError("invalid-response", "Invalid Qishui page");
				const p = {
					limit,
					offset
				};
				if ([
					"song_detail",
					"audio",
					"lyrics",
					"playlist_detail",
					"playlist_tracks",
					"artist_detail",
					"artist_songs"
				].includes(operation)) p.id = idOf(raw.id);
				if (raw.ownerId && !isAccountId(raw.ownerId)) throw new QishuiError("invalid-response", "Invalid Qishui owner ID");
				if (operation.startsWith("search")) {
					if (typeof raw.query !== "string" || raw.query.length > 500) throw new QishuiError("invalid-response", "Invalid Qishui search");
					p.query = raw.query.trim();
				}
				if (operation.startsWith("login_qr_") && operation !== "login_qr_key" && (typeof raw.key !== "string" || !/^[a-f0-9]{32}$/.test(raw.key))) throw new QishuiError("invalid-response", "Invalid QR key");
				let data;
				const userId = nowUser();
				switch (operation) {
					case "login_qr_key":
						data = await auth.start();
						break;
					case "login_qr_create":
						data = auth.qr(raw.key);
						break;
					case "login_qr_check":
						data = await auth.check(raw.key);
						if (data.state === "confirmed") feed.clear();
						break;
					case "login_qr_cancel":
						auth.cancel(raw.key);
						data = null;
						break;
					case "login_status":
						data = await auth.status();
						break;
					case "logout":
						auth.logout();
						feed.clear();
						data = null;
						break;
					case "song_detail":
						data = publicTrack(await catalog.track(p.id));
						break;
					case "lyrics":
						data = (await catalog.track(p.id)).display_info?.lyric_info || {};
						break;
					case "audio":
						if (![
							"standard",
							"high",
							"lossless",
							"hires"
						].includes(raw.quality)) throw new QishuiError("invalid-response", "Invalid Qishui audio quality");
						data = await resolveAudio(client, await catalog.withPlayer(p.id), raw.quality);
						break;
					case "playlist_detail":
					case "playlist_tracks":
						data = await catalog.playlist_tracks({
							...p,
							ownerId: raw.ownerId || ""
						});
						if (operation === "playlist_detail") data = data.collection || null;
						break;
					case "feed_modes":
						data = await feed.modes();
						break;
					case "feed":
						data = await feed.songs({
							scene: raw.scene,
							preference: raw.preference,
							queue: raw.queue === "explore" ? "explore" : "fm",
							first: raw.first === true,
							count: limit
						});
						break;
					case "liked_songs":
						data = await library.likedSongs();
						break;
					case "like_song":
						try {
							await library.likeSong({
								id: idOf(raw.id),
								liked: raw.liked
							});
						} finally {
							catalog.forgetPlaylist();
						}
						data = null;
						break;
					case "playlist_add_tracks":
					case "playlist_remove_tracks": {
						const id = idOf(raw.id);
						try {
							await library.editPlaylist({
								operation: operation === "playlist_add_tracks" ? "add" : "remove",
								id,
								ids: raw.ids
							});
						} finally {
							catalog.forgetPlaylist(id);
						}
						data = null;
						break;
					}
					case "recent_played":
						data = await library.recentPlayed({
							limit,
							offset
						});
						break;
					case "check_tracks":
						data = await library.checkTracks({ ids: raw.ids });
						break;
					case "dislike_song":
						if (typeof raw.disliked !== "boolean") throw new QishuiError("invalid-response", "Invalid Qishui dislike");
						await library.dislikeSong({
							id: idOf(raw.id),
							disliked: raw.disliked
						});
						data = null;
						break;
					default: data = p.query === "" ? {
						items: [],
						hasMore: false,
						nextOffset: offset
					} : await catalog[operation](p);
				}
				if (![
					"logout",
					"login_status",
					"login_qr_check"
				].includes(operation) && nowUser() !== userId) throw new QishuiError("unavailable", "Qishui account changed during the request");
				return {
					ok: true,
					data
				};
			} catch (error) {
				if (error instanceof QishuiError && typeof operation === "string" && operation.startsWith("login")) warn(`[Qishui] Sign-in operation failed: ${[
					error.code,
					error.stage,
					error.upstreamCode
				].filter(Boolean).join(" ")}`);
				if (error instanceof QishuiError) return {
					ok: false,
					error: {
						code: error.code,
						message: error.message,
						upstreamCode: error.upstreamCode,
						stage: error.stage
					}
				};
				return {
					ok: false,
					error: {
						code: "invalid-response",
						message: "Qishui operation failed"
					}
				};
			}
		} };
	}
	module.exports = {
		createQishuiApi,
		QISHUI_OPERATIONS
	};
}));
//#endregion
//#region node_modules/qishui-music-api/index.cjs
var require_qishui_music_api = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { createQishuiApi, QISHUI_OPERATIONS } = require_api();
	const { createQishuiDeviceId, isQishuiDeviceId, isAccountId } = require_protocol();
	module.exports = {
		createQishuiApi,
		QISHUI_OPERATIONS,
		createQishuiDeviceId,
		isQishuiDeviceId,
		isAccountId
	};
}));
//#endregion
//#region sources/qishui/main/session.cjs
var require_session = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { createQishuiDeviceId, isQishuiDeviceId, isAccountId } = require_qishui_music_api();
	const SESSION_KEY = "QISHUI_SESSION_V1";
	const DEVICE_KEY = "QISHUI_DEVICE_ID";
	function createSessionRepository({ store, safeStorage, warn = console.warn }) {
		let loaded = false;
		let current = null;
		let revision = 0;
		let deviceId = store.get(DEVICE_KEY);
		if (!isQishuiDeviceId(deviceId)) {
			deviceId = createQishuiDeviceId();
			store.set(DEVICE_KEY, deviceId);
		}
		const canEncrypt = () => safeStorage?.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== "basic_text";
		return {
			deviceId,
			get revision() {
				return revision;
			},
			get() {
				if (!loaded) {
					loaded = true;
					try {
						const sealed = store.get(SESSION_KEY);
						if (typeof sealed === "string" && canEncrypt()) {
							const value = JSON.parse(safeStorage.decryptString(Buffer.from(sealed, "base64")));
							if (value.version === 1 && isAccountId(value.userId) && value.ticket && value.guardKey && value.guardCert && value.guardTsSign && value.accessCode && Number.isFinite(value.expiresAt)) current = value;
						}
					} catch (error) {
						if (error instanceof SyntaxError) warn("[Qishui] Account could not be restored: the saved account is not readable");
						else warn("[Qishui] Account could not be restored", error);
					}
				}
				return current;
			},
			set(value) {
				loaded = true;
				current = {
					...value,
					version: 1
				};
				revision++;
				try {
					if (!canEncrypt()) throw new Error("OS credential encryption is unavailable");
					store.set(SESSION_KEY, safeStorage.encryptString(JSON.stringify(current)).toString("base64"));
				} catch {
					store.delete(SESSION_KEY);
					warn("[Qishui] Account kept in memory for this run; OS encryption is unavailable");
				}
			},
			clear() {
				loaded = true;
				current = null;
				revision++;
				store.delete(SESSION_KEY);
			}
		};
	}
	module.exports = {
		createSessionRepository,
		SESSION_KEY,
		DEVICE_KEY,
		isAccountId
	};
}));
//#endregion
//#region sources/qishui/main/qishuiApiBridge.cjs
var require_qishuiApiBridge = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { createQishuiApi, QISHUI_OPERATIONS } = require_qishui_music_api();
	const { createSessionRepository } = require_session();
	const withoutCookies = (fetch) => fetch ? (url, options = {}) => fetch(url, {
		...options,
		credentials: "omit"
	}) : fetch;
	function createQishuiApiBridge({ store, safeStorage, fetch, log = console.info, warn = console.warn, onAudioSource = () => {}, apiFactory = createQishuiApi }) {
		const sessions = createSessionRepository({
			store,
			safeStorage,
			warn
		});
		const api = apiFactory({
			deviceId: sessions.deviceId,
			sessions,
			fetch: withoutCookies(fetch),
			log
		});
		return { async request(operation, params = {}) {
			try {
				if (!QISHUI_OPERATIONS.includes(operation)) return {
					ok: false,
					error: {
						code: "unsupported",
						message: "Unsupported Qishui operation"
					}
				};
				const result = await api.request(operation, params);
				if (result.ok && operation === "audio" && result.data?.url) onAudioSource(result.data.url);
				return result;
			} catch (error) {
				warn("[Qishui] Bridge request failed", { operation }, error);
				return {
					ok: false,
					error: {
						code: "invalid-response",
						message: "Qishui operation failed"
					}
				};
			}
		} };
	}
	module.exports = { createQishuiApiBridge };
}));
//#endregion
//#region sources/qishui/main/mediaCors.cjs
var require_mediaCors = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	function createQishuiMediaPolicy({ now = Date.now } = {}) {
		const issued = /* @__PURE__ */ new Map();
		const normalize = (raw) => {
			try {
				const url = new URL(raw);
				return url.protocol === "https:" && !url.username && !url.password ? url : null;
			} catch {
				return null;
			}
		};
		const register = (raw) => {
			const url = normalize(raw);
			if (!url) return;
			issued.delete(url.href);
			issued.set(url.href, now() + 72e5);
			while (issued.size > 2048) issued.delete(issued.keys().next().value);
		};
		const allows = (details) => {
			if (![
				"GET",
				"HEAD",
				"OPTIONS"
			].includes(details.method) || ![
				"media",
				"xhr",
				"image"
			].includes(details.resourceType)) return false;
			const url = normalize(details.url);
			if (!url) return false;
			if ((issued.get(url.href) || 0) > now()) return true;
			issued.delete(url.href);
			return ["image", "xhr"].includes(details.resourceType) && /(?:^|\.)(?:byteimg\.com|douyinpic\.com|douyinstatic\.com|pstatp\.com)$/.test(url.hostname) && (details.resourceType === "image" || /^image\//i.test(String(Object.entries(details.responseHeaders || {}).find(([key]) => key.toLowerCase() === "content-type")?.[1] || "")));
		};
		return {
			register,
			allows,
			followRedirect(details) {
				if (allows(details)) register(details.redirectURL);
			}
		};
	}
	module.exports = { createQishuiMediaPolicy };
}));
//#endregion
//#region sources/qishui/main/index.ts
var import_qishuiApiBridge = require_qishuiApiBridge();
var import_mediaCors = require_mediaCors();
const ISSUED_URL_TTL_MS = 72e5;
const IMAGE_HOSTS = [
	"byteimg.com",
	"douyinpic.com",
	"douyinstatic.com",
	"pstatp.com"
].flatMap((host) => [host, `*.${host}`]);
/** Whether `url` is an https address: the only ones the policy registered. */
const isHttps = (url) => {
	try {
		return new URL(url).protocol === "https:";
	} catch {
		return false;
	}
};
/** api.seal in the shape session.cjs reads (Electron's safeStorage): it is what main.cjs handed in before. */
const sealAsSafeStorage = (seal) => ({
	isEncryptionAvailable: () => seal.available(),
	encryptString: (text) => Buffer.from(seal.seal(text), "base64"),
	decryptString: (sealed) => seal.open(sealed.toString("base64"))
});
/** main 入口。 */
function activate(api) {
	const mediaPolicy = (0, import_mediaCors.createQishuiMediaPolicy)();
	const issued = api.media.allow({
		followRedirects: true,
		ttlMs: ISSUED_URL_TTL_MS
	});
	api.media.allow({
		hosts: IMAGE_HOSTS,
		test: (request) => mediaPolicy.allows(request),
		followRedirects: true,
		ttlMs: ISSUED_URL_TTL_MS
	});
	const bridge = (0, import_qishuiApiBridge.createQishuiApiBridge)({
		store: api.legacy.store,
		safeStorage: sealAsSafeStorage(api.seal),
		fetch: (url, options) => api.net.fetch(url, options),
		onAudioSource: (url) => {
			mediaPolicy.register(url);
			if (isHttps(url)) issued.add(url);
		}
	});
	api.rpc.handle("request", (operation, params) => bridge.request(String(operation), params && typeof params === "object" ? params : {}));
}
//#endregion
module.exports = activate;
