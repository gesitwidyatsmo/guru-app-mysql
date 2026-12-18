import UrutanSiswaView from '@/app/components/UrutanSiswaView';

export default function WaliKelasUrutanSiswaPage() {
	return (
		<UrutanSiswaView
			basePath='/wali-kelas/urutan'
			backHref='/wali-kelas/biodata'
			backTitle='Kembali ke Biodata Siswa'
			onlyWali={true}
		/>
	);
}
