import { headers, cookies } from 'next/headers';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getWaliClassesForUser } from '@/lib/eraporAuth';
import ERaporLayoutClient from './ERaporLayoutClient';

export default async function ERaporLayout({ children }) {
	const headersList = await headers();
	const cookieStore = await cookies();

	const initialRole = headersList.get('x-user-role') || cookieStore.get('user_role')?.value || 'Guru';
	const userId = headersList.get('x-user-id') || null;
	const rawName = headersList.get('x-user-name') || cookieStore.get('user_name')?.value;
	const initialName = rawName ? decodeURIComponent(rawName) : '';

	let initialIsWaliKelas = false;

	// Cek status Wali Kelas secara konsisten (id_wali_kelas, tabel wali_kelas, & strict nama wali_kelas)
	if (userId) {
		try {
			const waliClasses = await getWaliClassesForUser(supabaseAdmin, {
				userId,
				userName: initialName,
			});
			initialIsWaliKelas = waliClasses.length > 0;
		} catch (err) {
			console.error('Error server-side wali check:', err);
		}
	}

	return (
		<ERaporLayoutClient
			initialRole={initialRole}
			initialIsWaliKelas={initialIsWaliKelas}
			initialName={initialName}
			userId={userId}>
			{children}
		</ERaporLayoutClient>
	);
}
