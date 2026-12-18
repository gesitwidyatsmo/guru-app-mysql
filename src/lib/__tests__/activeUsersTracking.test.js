jest.mock('next/server', () => {
	class MockNextResponse {
		constructor(body = null, init = {}) {
			this.body = body;
			this.status = init.status || 200;
		}
		static json(body, init = {}) {
			return new MockNextResponse(body, init);
		}
	}
	return { NextResponse: MockNextResponse };
});

jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: jest.fn(),
	},
}));

jest.mock('@/lib/eraporAuth', () => ({
	getERaporAuth: jest.fn(),
}));

import {
	PING_THROTTLE_MS,
	classifyUserActivity,
	formatRelativeTimeID,
} from '@/lib/activeUsersUtils';
import { POST as postPing } from '@/app/api/auth/ping/route';
import { GET as getActiveUsers } from '@/app/api/admin/active-users/route';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';

describe('activeUsersUtils', () => {
	test('PING_THROTTLE_MS is 2 minutes', () => {
		expect(PING_THROTTLE_MS).toBe(2 * 60 * 1000);
	});

	test('classifyUserActivity detects active_now (< 5 min)', () => {
		const nowMs = new Date('2026-12-12T08:10:00+07:00').getTime();
		const res = classifyUserActivity(
			{ last_seen_at: '2026-12-12T08:08:30+07:00', last_logout_at: null },
			nowMs
		);
		expect(res.status).toBe('active_now');
		expect(res.relativeTime).toBe('1 menit lalu');
	});

	test('classifyUserActivity detects recent (5-15 min)', () => {
		const nowMs = new Date('2026-12-12T08:15:00+07:00').getTime();
		const res = classifyUserActivity(
			{ last_seen_at: '2026-12-12T08:05:00+07:00', last_logout_at: null },
			nowMs
		);
		expect(res.status).toBe('recent');
		expect(res.relativeTime).toBe('10 menit lalu');
	});

	test('classifyUserActivity prioritizes logged_out when logout is newer than last_seen_at', () => {
		const nowMs = new Date('2026-12-12T08:10:00+07:00').getTime();
		const res = classifyUserActivity(
			{
				last_seen_at: '2026-12-12T08:08:00+07:00',
				last_logout_at: '2026-12-12T08:09:30+07:00',
			},
			nowMs
		);
		expect(res.status).toBe('logged_out');
		expect(res.relativeTime).toBe('30 detik lalu');
	});

	test('classifyUserActivity detects today vs inactive vs never', () => {
		const nowMs = new Date('2026-12-12T14:00:00+07:00').getTime();
		expect(
			classifyUserActivity({ last_seen_at: '2026-12-12T07:30:00+07:00' }, nowMs).status
		).toBe('today');
		expect(
			classifyUserActivity({ last_seen_at: '2026-12-11T15:00:00+07:00' }, nowMs).status
		).toBe('inactive');
		expect(classifyUserActivity({}, nowMs).status).toBe('never');
	});

	test('formatRelativeTimeID formats seconds, minutes, hours, days', () => {
		const nowMs = new Date('2026-12-12T10:00:00Z').getTime();
		expect(formatRelativeTimeID('2026-12-12T09:59:58Z', nowMs)).toBe('Baru saja');
		expect(formatRelativeTimeID('2026-12-12T09:59:30Z', nowMs)).toBe('30 detik lalu');
		expect(formatRelativeTimeID('2026-12-12T09:55:00Z', nowMs)).toBe('5 menit lalu');
		expect(formatRelativeTimeID('2026-12-12T07:00:00Z', nowMs)).toBe('3 jam lalu');
		expect(formatRelativeTimeID('2026-12-10T10:00:00Z', nowMs)).toBe('2 hari lalu');
	});
});

describe('API /api/auth/ping', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	test('returns 401 when unauthenticated', async () => {
		getERaporAuth.mockResolvedValue({ userId: null, role: null, userName: '' });
		const res = await postPing({});
		expect(res.status).toBe(401);
	});

	test('updates last_seen_at for authenticated user', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'UID-123', role: 'Guru', userName: 'Budi' });
		const eqMock = jest.fn().mockResolvedValue({ error: null });
		const updateMock = jest.fn(() => ({ eq: eqMock }));
		supabaseAdmin.from.mockReturnValue({ update: updateMock });

		const res = await postPing({});
		expect(res.status).toBe(200);
		expect(res.body.ok).toBe(true);
		expect(supabaseAdmin.from).toHaveBeenCalledWith('users');
		expect(updateMock).toHaveBeenCalledWith(
			expect.objectContaining({ last_seen_at: expect.any(String) })
		);
		expect(eqMock).toHaveBeenCalledWith('id_user', 'UID-123');
	});
});

describe('API /api/admin/active-users', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	test('returns 403 for non-admin role', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'UID-2', role: 'Guru', userName: 'Guru' });
		const res = await getActiveUsers({});
		expect(res.status).toBe(403);
	});

	test('returns sorted enriched users and summary for Admin', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'UID-1', role: 'Admin', userName: 'Admin' });
		const now = Date.now();
		const twoMinAgo = new Date(now - 2 * 60 * 1000).toISOString();
		const tenMinAgo = new Date(now - 10 * 60 * 1000).toISOString();
		const oneMinAgo = new Date(now - 60 * 1000).toISOString();

		const selectMock = jest.fn().mockResolvedValue({
			data: [
				{
					id_user: 'U3',
					username: 'guru3',
					nama_lengkap: 'Guru Logout',
					role: 'Guru',
					last_seen_at: twoMinAgo,
					last_logout_at: oneMinAgo,
				},
				{
					id_user: 'U2',
					username: 'guru2',
					nama_lengkap: 'Guru Recent',
					role: 'Guru',
					last_seen_at: tenMinAgo,
					last_logout_at: null,
				},
				{
					id_user: 'U1',
					username: 'guru1',
					nama_lengkap: 'Guru Aktif',
					role: 'Guru',
					last_seen_at: oneMinAgo,
					last_logout_at: null,
				},
			],
			error: null,
		});
		supabaseAdmin.from.mockReturnValue({ select: selectMock });

		const res = await getActiveUsers({});
		expect(res.status).toBe(200);
		expect(res.body.summary).toEqual({
			total: 3,
			active_now: 1,
			recent: 1,
			today: 0,
			logged_out: 1,
			inactive: 0,
			never: 0,
		});
		expect(res.body.users.map((u) => u.id_user)).toEqual(['U1', 'U2', 'U3']);
	});
});
