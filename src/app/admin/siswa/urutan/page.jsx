import UrutanSiswaView from '@/app/components/UrutanSiswaView';

export default function UrutanSiswaPage() {
	return (
		<UrutanSiswaView
			basePath='/admin/siswa/urutan'
			backHref='/admin/siswa'
			backTitle='Kembali ke Master Siswa'
		/>
	);
}
