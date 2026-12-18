'use client';

function normalizePublicUrlBase() {
	return String(process.env.NEXT_PUBLIC_R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
}

function getClientR2PublicUrl(bucketName, filePath) {
	const cleanBucket = String(bucketName || '').replace(/^\/+|\/+$/g, '');
	const cleanPath = String(filePath || '').replace(/^\/+/, '');
	const key = cleanBucket ? `${cleanBucket}/${cleanPath}` : cleanPath;
	const base = normalizePublicUrlBase();
	if (base) {
		const encodedPath = key
			.split('/')
			.map((s) => encodeURIComponent(s))
			.join('/');
		return `${base}/${encodedPath}`;
	}
	return `/api/storage/file?key=${encodeURIComponent(key)}`;
}

class ClientQueryBuilder {
	constructor(table) {
		this._spec = {
			table,
			action: 'select',
			select: '*',
			selectOptions: {},
			hasSelect: false,
			filters: [],
			orders: [],
			limit: null,
			offset: null,
			singleMode: null,
			payload: null,
			upsertOptions: {},
		};
	}

	select(columns = '*', options = {}) {
		this._spec.hasSelect = true;
		this._spec.select = columns || '*';
		if (options && typeof options === 'object') {
			this._spec.selectOptions = options;
		}
		return this;
	}

	insert(payload) {
		this._spec.action = 'insert';
		this._spec.payload = payload;
		return this;
	}

	update(payload) {
		this._spec.action = 'update';
		this._spec.payload = payload;
		return this;
	}

	upsert(payload, options = {}) {
		this._spec.action = 'upsert';
		this._spec.payload = payload;
		this._spec.upsertOptions = options || {};
		return this;
	}

	delete() {
		this._spec.action = 'delete';
		return this;
	}

	eq(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'eq', val });
		return this;
	}

	neq(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'neq', val });
		return this;
	}

	gt(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'gt', val });
		return this;
	}

	gte(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'gte', val });
		return this;
	}

	lt(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'lt', val });
		return this;
	}

	lte(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'lte', val });
		return this;
	}

	like(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'like', val });
		return this;
	}

	ilike(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'ilike', val });
		return this;
	}

	is(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'is', val });
		return this;
	}

	in(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'in', val });
		return this;
	}

	contains(col, val) {
		this._spec.filters.push({ type: 'op', col, op: 'contains', val });
		return this;
	}

	filter(col, op, val) {
		this._spec.filters.push({ type: 'filter', col, op, val });
		return this;
	}

	not(col, op, val) {
		this._spec.filters.push({ type: 'not', col, op, val });
		return this;
	}

	match(obj) {
		this._spec.filters.push({ type: 'match', obj });
		return this;
	}

	or(expr) {
		this._spec.filters.push({ type: 'or', expr });
		return this;
	}

	order(col, { ascending = true, nullsFirst } = {}) {
		this._spec.orders.push({ col, ascending, nullsFirst });
		return this;
	}

	limit(n) {
		this._spec.limit = n;
		return this;
	}

	range(from, to) {
		const start = Math.max(0, parseInt(from, 10) || 0);
		const end = Math.max(start, parseInt(to, 10) || start);
		this._spec.offset = start;
		this._spec.limit = end - start + 1;
		return this;
	}

	single() {
		this._spec.singleMode = 'single';
		return this;
	}

	maybeSingle() {
		this._spec.singleMode = 'maybeSingle';
		return this;
	}

	async execute() {
		try {
			const res = await fetch('/api/client-query', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(this._spec),
				cache: 'no-store',
			});
			const json = await res.json().catch(() => ({}));
			if (!res.ok) {
				return {
					data: null,
					error: json?.error || { message: `Request failed (${res.status})`, code: String(res.status) },
					count: null,
				};
			}
			return {
				data: json.data ?? null,
				error: json.error ?? null,
				count: json.count ?? null,
			};
		} catch (err) {
			return {
				data: null,
				error: { message: err?.message || 'Network error', code: 'NETWORK_ERROR' },
				count: null,
			};
		}
	}

	then(resolve, reject) {
		return this.execute().then(resolve, reject);
	}
}

let client;

export function createClient() {
	if (!client) {
		client = {
			from(table) {
				return new ClientQueryBuilder(table);
			},
			auth: {
				async getUser() {
					try {
						const res = await fetch('/api/auth/me', { cache: 'no-store' });
						if (!res.ok) {
							return { data: { user: null }, error: null };
						}
						const json = await res.json();
						const u = json?.user;
						if (!u?.id) {
							return { data: { user: null }, error: null };
						}
						return {
							data: {
								user: {
									id: u.id,
									id_user: u.id,
									username: u.username,
									nama_lengkap: u.nama_lengkap,
									role: u.role,
									nip: u.nip || '',
								},
							},
							error: null,
						};
					} catch (err) {
						return { data: { user: null }, error: err };
					}
				},
				async signOut() {
					await fetch('/api/logout', { method: 'POST' }).catch(() => {});
					return { error: null };
				},
			},
			storage: {
				from(bucketName) {
					return {
						async upload(filePath, fileData, options = {}) {
							try {
								const form = new FormData();
								form.append('bucket', bucketName);
								form.append('path', filePath);
								form.append('upsert', options?.upsert ? 'true' : 'false');
								if (options?.contentType) form.append('contentType', options.contentType);
								form.append('file', fileData);

								const res = await fetch('/api/storage/upload', {
									method: 'POST',
									body: form,
								});
								const json = await res.json().catch(() => ({}));
								if (!res.ok || json.error) {
									return { data: null, error: { message: json.error || 'Upload gagal' } };
								}
								return { data: { path: filePath, key: json.key }, error: null };
							} catch (err) {
								return { data: null, error: { message: err?.message || 'Upload error' } };
							}
						},
						async remove(paths) {
							try {
								const res = await fetch('/api/storage/delete', {
									method: 'POST',
									headers: { 'Content-Type': 'application/json' },
									body: JSON.stringify({ bucket: bucketName, paths }),
								});
								const json = await res.json().catch(() => ({}));
								if (!res.ok || json.error) {
									return { data: null, error: { message: json.error || 'Delete gagal' } };
								}
								return { data: json.data || [], error: null };
							} catch (err) {
								return { data: null, error: { message: err?.message || 'Delete error' } };
							}
						},
						getPublicUrl(filePath) {
							return {
								data: {
									publicUrl: getClientR2PublicUrl(bucketName, filePath),
								},
							};
						},
					};
				},
			},
		};
	}
	return client;
}
