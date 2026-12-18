'use client';

import SchoolProfileSettingsPanel from '@/components/SchoolProfileSettingsPanel';
import { useAdminAuth } from '../AdminLayoutClient';

export default function AdminSekolahPage() {
	const { role: authRole } = useAdminAuth();

	return (
		<SchoolProfileSettingsPanel
			userRole={authRole || 'Admin'}
			titimangsaHref={authRole === 'Kepala Sekolah' ? '/kepsek/titimangsa' : '/kurikulum/rapor'}
			cetakHref={authRole === 'Kepala Sekolah' ? '/kepsek/rapor/cetak' : '/kurikulum/rapor/cetak'}
		/>
	);
}
