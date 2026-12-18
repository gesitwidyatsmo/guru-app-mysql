import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
	try {
		const db = await createClient();
		const {
			data: { user },
			error: authError,
		} = await db.auth.getUser();

		if (authError || !user) {
			return NextResponse.json({ error: 'Belum login', user: null }, { status: 401 });
		}

		const { data: userProfile, error: profileError } = await db
			.from('users')
			.select('id_user, username, nama_lengkap, role, nip')
			.eq('id_user', user.id)
			.single();

		if (profileError || !userProfile) {
			return NextResponse.json({ error: 'Profil tidak valid', user: null }, { status: 401 });
		}

		return NextResponse.json(
			{
				message: 'Terautentikasi',
				user: {
					id: userProfile.id_user,
					username: userProfile.username,
					nama_lengkap: userProfile.nama_lengkap,
					role: userProfile.role,
					nip: userProfile.nip || '',
				},
			},
			{
				status: 200,
				headers: {
					'x-server-time': new Date().toISOString(),
				},
			}
		);
	} catch (error) {
		console.error('Error Auth Me:', error);
		return NextResponse.json({ error: 'Sesi tidak valid', user: null }, { status: 401 });
	}
}
