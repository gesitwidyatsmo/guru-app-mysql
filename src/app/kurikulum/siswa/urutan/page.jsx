import UrutanSiswaView from '@/app/components/UrutanSiswaView';

export default function KurikulumUrutanSiswaPage() {
	return (
		<UrutanSiswaView
			basePath='/kurikulum/siswa/urutan'
			backHref='/kurikulum'
			backTitle='Kembali ke Portal Kurikulum'
		/>
	);
}
