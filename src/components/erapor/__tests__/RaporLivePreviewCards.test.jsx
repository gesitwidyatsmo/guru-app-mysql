import { fireEvent, render, screen } from '@testing-library/react';
import {
	RaporCoverAndSchoolPreview,
	RaporTitimangsaLivePreview,
} from '@/components/erapor/RaporLivePreviewCards';

describe('RaporLivePreviewCards', () => {
	it('merender preview langsung Cover Rapor dan beralih ke Lembar 2 Identitas Sekolah', () => {
		render(
			<RaporCoverAndSchoolPreview
				profil={{
					nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH',
					npsn: '69953165',
					nis_nss_nds: '202140203001',
					kementerian: 'YAYASAN AL-ISHLAH KUALA GADING',
					kementerian_rapor: 'KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH',
					alamat: 'Jl. Perintis Desa Kuala Gading',
					kelurahan_desa: 'Kuala Gading',
					kecamatan: 'Batang Cenaku',
					kota_kabupaten: 'Indragiri Hulu',
					provinsi: 'Riau',
					website: 'www.tebuireng4.com',
					email: 'tebuireng4@example.com',
				}}
			/>
		);

		expect(screen.getByText('RAPOR')).toBeInTheDocument();
		expect(screen.getByText('SMP IT TEBUIRENG 4 AL-ISHLAH')).toBeInTheDocument();
		expect(screen.getByText('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH')).toBeInTheDocument();
		expect(screen.queryByText(/YAYASAN AL-ISHLAH/i)).not.toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: /Lembar 2/i }));
		expect(screen.getByText('202140203001')).toBeInTheDocument();
		expect(screen.getByText('Kuala Gading')).toBeInTheDocument();
		expect(screen.getByText('Batang Cenaku')).toBeInTheDocument();
		expect(screen.getByText('Indragiri Hulu')).toBeInTheDocument();
		expect(screen.getByText('Riau')).toBeInTheDocument();
	});

	it('merender preview langsung Titimangsa dan TTD Kepala Sekolah sesuai input formulir', () => {
		render(
			<RaporTitimangsaLivePreview
				settings={{ nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH' }}
				unifiedForm={{
					tahun_ajaran: '2026/2027',
					semester: '2',
					tempat_rapor: 'Kuala Gading',
					tanggal_rapor: '19 Juni 2027',
					nama_kepsek: 'Mujib Kodar, S.Pd,I',
					nip_kepsek: '198501012010011002',
					alamat_sekolah: 'Jl. Perintis Desa Kuala Gading',
				}}
			/>
		);

		expect(screen.getByText('2 (Genap)')).toBeInTheDocument();
		expect(screen.getByText('2026/2027')).toBeInTheDocument();
		expect(screen.getByText('19 Juni 2027')).toBeInTheDocument();
		expect(screen.getByText('Mujib Kodar, S.Pd,I')).toBeInTheDocument();
		expect(screen.getByText('NIP. 198501012010011002')).toBeInTheDocument();
	});
});
