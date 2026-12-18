/**
 * Generator Dokumen PDF Vektor Resmi E-Rapor (Custom Portrait 216mm x 300mm)
 * Menggunakan jsPDF + jspdf-autotable agar hasil cetak 100% identik di semua browser & perangkat
 * tanpa bergantung pada pengaturan Paper Size maupun Headers/Footers browser.
 */

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DEFAULT_LOGO_KIRI } from '@/lib/defaultLogos';
import {
	buildRaporDocumentTitle,
	buildRaporPdfFilename,
	DEFAULT_A4_OFFSET_X_MM,
	DEFAULT_A4_OFFSET_Y_MM,
	estimateClosingBlockHeightMm,
	formatBiodataTextTitleCase,
	formatStudentNameTitleCase,
	paginateRaporSubjects,
	RAPOR_CLOSING_FIT_STEPS,
	RAPOR_FIT_STEPS,
	RAPOR_PAPER_MODES,
	resolveRaporCoverMinistry,
	resolveRaporPageGeometry,
	resolveStudentBiodataDisplay,
} from '@/lib/eraporPrintUtils';

const PT_TO_MM = 0.352778;

const GRADE_COL_WIDTHS = {
	no: 9.5,
	mapel: 37.6,
	nilai: 14.3,
	capaian: 132.6,
};

function buildPdfLayout(geo) {
	const fixedMarginLeft = geo.fixedPrintPad.left;
	const fixedMarginRight = geo.fixedPrintPad.right;
	const fixedContentW = Number((geo.pageWidthMm - fixedMarginLeft - fixedMarginRight).toFixed(2));

	const stdMarginLeft = geo.stdPad.left;
	const stdMarginRight = geo.stdPad.right;
	const stdContentW = Number((geo.pageWidthMm - stdMarginLeft - stdMarginRight).toFixed(2));

	return {
		isA4Compensation: geo.isA4Compensation,
		pageWidthMm: geo.pageWidthMm,
		pageHeightMm: geo.pageHeightMm,
		pageFormat: [geo.pageWidthMm, geo.pageHeightMm],
		offsetX: geo.offsetXMm,
		offsetY: geo.offsetYMm,
		fixedMarginLeft,
		fixedMarginRight,
		fixedContentW,
		fixedBottomMargin: Math.max(7, geo.fixedPrintPad.bottom),
		stdMarginLeft,
		stdMarginRight,
		stdContentW,
		stdCenterX: stdMarginLeft + stdContentW / 2,
		fixedCenterX: fixedMarginLeft + fixedContentW / 2,
		coverCenterX: geo.pageWidthMm / 2 + geo.offsetXMm,
		colWidths: {
			no: GRADE_COL_WIDTHS.no,
			mapel: GRADE_COL_WIDTHS.mapel,
			nilai: GRADE_COL_WIDTHS.nilai,
			capaian: Number(Math.max(80, fixedContentW - GRADE_COL_WIDTHS.no - GRADE_COL_WIDTHS.mapel - GRADE_COL_WIDTHS.nilai).toFixed(2)),
		},
	};
}

const DEFAULT_PDF_LAYOUT = buildPdfLayout(resolveRaporPageGeometry());

/**
 * Menghasilkan nama file PDF rapor yang rapi sesuai mode siswa/rombel & jenis lembar.
 */
export function resolveRaporFilename(options = {}) {
	return buildRaporPdfFilename(options);
}

/**
 * Memilih tahap ukuran font tabel nilai (`RAPOR_FIT_STEPS`) terbesar yang muat pada ruang tinggi
 * yang tersedia di halaman A4. Bila deskripsi pendek dan masih ada sisa ruang, tambahkan padding
 * vertikal proporsional agar tabel tampak seimbang seperti `FitGradeSheet`.
 */
export function selectPdfGradeFitStep(
	doc,
	subjects = [],
	availableHeightMm = 175,
	colWidths = GRADE_COL_WIDTHS
) {
	const list = Array.isArray(subjects) ? subjects : [];
	const headerHeightMm = 11.5;
	const usableMapelWidth = Math.max(20, (colWidths.mapel || 37.6) - 3.2);
	const usableCapaianWidth = Math.max(40, (colWidths.capaian || 132.6) - 3.6);

	const measureAtStep = (step) => {
		const capLineHeightMm = step.fs * PT_TO_MM * 1.28;
		const mapelLineHeightMm = step.mapelFs * PT_TO_MM * 1.28;
		const basePadY = Math.max(0.75, step.py / 3.78);

		if (list.length === 0) {
			return { totalHeightMm: headerHeightMm + 11, padY: basePadY };
		}

		let rowsHeightMm = 0;
		list.forEach((m) => {
			doc.setFont('helvetica', 'bold');
			doc.setFontSize(step.mapelFs);
			const mapelLines = doc.splitTextToSize(
				String(m?.nama_mapel || m?.nama || '-'),
				usableMapelWidth
			);

			doc.setFont('helvetica', 'normal');
			doc.setFontSize(step.fs);
			const capaianLines = doc.splitTextToSize(
				String(m?.capaian || '-'),
				usableCapaianWidth
			);

			const contentH = Math.max(
				mapelLines.length * mapelLineHeightMm,
				capaianLines.length * capLineHeightMm,
				4.5
			);
			rowsHeightMm += contentH + basePadY * 2 + 0.35;
		});

		return { totalHeightMm: headerHeightMm + rowsHeightMm, padY: basePadY };
	};

	let chosenIndex = RAPOR_FIT_STEPS.length - 1;
	let chosenMeasure = null;

	for (let i = 0; i < RAPOR_FIT_STEPS.length; i++) {
		const m = measureAtStep(RAPOR_FIT_STEPS[i]);
		if (m.totalHeightMm <= availableHeightMm) {
			chosenIndex = i;
			chosenMeasure = m;
			break;
		}
		if (i === RAPOR_FIT_STEPS.length - 1) {
			chosenMeasure = m;
		}
	}

	const step = RAPOR_FIT_STEPS[chosenIndex];
	const fits = chosenMeasure ? chosenMeasure.totalHeightMm <= availableHeightMm : true;
	let padY = chosenMeasure?.padY ?? Math.max(0.75, step.py / 3.78);

	// Samakan peregangan baris dengan FitGradeSheet (FILL_RESERVE_PX=16px ≈ 4.2mm, maks extra ~11.9mm/baris => extraPadY maks 2.95mm)
	if (fits && list.length > 0 && chosenMeasure) {
		const freeMm = availableHeightMm - chosenMeasure.totalHeightMm - 4.2;
		if (freeMm > 1.5) {
			const extraPadY = Math.min(2.95, freeMm / list.length / 2);
			if (extraPadY >= 0.3) {
				padY += extraPadY;
			}
		}
	}

	return {
		stepIndex: chosenIndex,
		step,
		padY: Number(padY.toFixed(2)),
		fits,
	};
}

function drawCenteredUnderlinedText(doc, text, centerX, y) {
	const safeText = String(text || '-');
	doc.text(safeText, centerX, y, { align: 'center' });
	const textW = doc.getTextWidth(safeText);
	if (textW > 0) {
		doc.setLineWidth(0.25);
		doc.line(centerX - textW / 2, y + 0.7, centerX + textW / 2, y + 0.7);
	}
}

function drawKeyValueRows(doc, rows, { x, startY, labelWidth, colonWidth = 3, valueWidth, fontSize = 9.5, lineHeight = 4.2, rowGap = 0.8 }) {
	let y = startY;
	doc.setFontSize(fontSize);

	rows.forEach((row) => {
		if (row.sectionHeader) {
			doc.setFont('helvetica', 'bold');
			doc.text(String(row.label), x + (row.indent || 0), y);
			y += lineHeight + rowGap;
			return;
		}

		const indent = row.indent || 0;
		const effLabelX = x + indent;
		const effColonX = x + labelWidth;
		const effValX = effColonX + colonWidth;

		if (row.no) {
			doc.setFont('helvetica', 'bold');
			doc.text(String(row.no), x, y);
		}

		doc.setFont('helvetica', row.labelBold ? 'bold' : 'normal');
		if (row.label) {
			doc.text(String(row.label), effLabelX, y);
		}
		if (row.showColon !== false) {
			doc.text(':', effColonX, y);
		}

		doc.setFont('helvetica', row.valueBold ? 'bold' : 'normal');
		if (row.valueColor) {
			doc.setTextColor(...row.valueColor);
		} else {
			doc.setTextColor(0, 0, 0);
		}

		const valStr = String(row.value ?? '-');
		const wrapped = doc.splitTextToSize(valStr, Math.max(20, valueWidth));
		wrapped.forEach((line, idx) => {
			doc.text(line, effValX, y + idx * lineHeight);
		});

		doc.setTextColor(0, 0, 0);
		y += Math.max(1, wrapped.length) * lineHeight + (row.rowGap ?? rowGap);
	});

	return y;
}

function setSafeCharSpace(doc, space = 0) {
	if (typeof doc.setCharSpace === 'function') {
		doc.setCharSpace(space);
	}
}

/**
 * Menggambar Header Identitas Siswa & Sekolah (Pola A) di bagian paling atas halaman nilai/penutup.
 * Judul "LAPORAN HASIL BELAJAR (RAPOR)" diletakkan di bawah garis pembatas hanya saat `showTitle = true`.
 */
function drawStudentRunningHeader(
	doc,
	bundle,
	sekolah,
	{ semesterLabel, tahunAjaran, showTitle = false, layout = DEFAULT_PDF_LAYOUT }
) {
	const marginLeft = layout.fixedMarginLeft;
	const marginRight = layout.fixedMarginRight;
	const contentW = layout.fixedContentW;
	const startY = 12 + layout.offsetY;

	const leftRows = [
		{ label: 'Nama Peserta Didik', value: formatStudentNameTitleCase(bundle?.siswa?.nama_lengkap), labelBold: true, valueBold: true },
		{ label: 'NIS / NISN', value: `${bundle?.siswa?.nis || '-'} / ${bundle?.siswa?.nisn || '-'}`, labelBold: true },
		{ label: 'Nama Sekolah', value: sekolah?.nama_sekolah || '-', labelBold: true },
		{ label: 'Alamat Sekolah', value: sekolah?.alamat || '-', labelBold: true },
	];

	const rightRows = [
		{ label: 'Kelas', value: bundle?.kelas?.nama_kelas || '-', labelBold: true, valueBold: true },
		{ label: 'Fase', value: bundle?.kelas?.fase || 'D', labelBold: true },
		{ label: 'Semester', value: semesterLabel || '-', labelBold: true },
		{ label: 'Tahun Pelajaran', value: tahunAjaran || '-', labelBold: true },
	];

	const leftEndY = drawKeyValueRows(doc, leftRows, {
		x: marginLeft,
		startY,
		labelWidth: 35,
		colonWidth: 3.5,
		valueWidth: Math.min(75, Math.max(55, contentW - 73.5 - 40.5)),
		fontSize: 9.5,
		lineHeight: 3.9,
		rowGap: 0.65,
	});

	const rightEndY = drawKeyValueRows(doc, rightRows, {
		x: layout.pageWidthMm - marginRight - 73.5,
		startY,
		labelWidth: 27,
		colonWidth: 3.5,
		valueWidth: 43,
		fontSize: 9.5,
		lineHeight: 3.9,
		rowGap: 0.65,
	});

	const lineY = Math.max(leftEndY, rightEndY) + 1.2;
	doc.setDrawColor(0, 0, 0);
	doc.setLineWidth(0.55);
	doc.line(marginLeft, lineY, marginLeft + contentW, lineY);

	if (showTitle) {
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(11.5);
		doc.setTextColor(0, 0, 0);
		setSafeCharSpace(doc, 0.25);
		doc.text('LAPORAN HASIL BELAJAR (RAPOR)', layout.fixedCenterX, lineY + 5.5, { align: 'center' });
		setSafeCharSpace(doc, 0);
		return lineY + 9.2;
	}

	return lineY + 5.2;
}

function drawCoverSheet(doc, bundle, sekolah, { logoDataUrl, logoAspect = 1, layout = DEFAULT_PDF_LAYOUT }) {
	const centerX = layout.coverCenterX;
	const oy = layout.offsetY;
	doc.setTextColor(0, 0, 0);

	// Header Cover
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(18);
	setSafeCharSpace(doc, 0.4);
	doc.text('RAPOR', centerX, 26 + oy, { align: 'center' });

	doc.setFontSize(15);
	setSafeCharSpace(doc, 0.25);
	const schoolLines = doc.splitTextToSize(
		String(sekolah?.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH').toUpperCase(),
		170
	);
	schoolLines.forEach((line, idx) => {
		doc.text(line, centerX, 34 + oy + idx * 6.5, { align: 'center' });
	});
	setSafeCharSpace(doc, 0);

	// Logo Tengah
	if (logoDataUrl && typeof logoDataUrl === 'string' && logoDataUrl.startsWith('data:image')) {
		try {
			const fmt = logoDataUrl.includes('image/jpeg') || logoDataUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
			const maxBox = 58;
			let drawW = maxBox;
			let drawH = maxBox;
			if (logoAspect > 1) {
				drawH = maxBox / logoAspect;
			} else if (logoAspect > 0 && logoAspect < 1) {
				drawW = maxBox * logoAspect;
			}
			const logoX = centerX - drawW / 2;
			const logoY = 112 + oy - drawH / 2;
			doc.addImage(logoDataUrl, fmt, logoX, logoY, drawW, drawH);
		} catch (err) {
			console.warn('Gagal merender logo pada PDF Cover:', err);
		}
	}

	// Kotak Identitas Siswa (tinggi adaptif bila nama 2 baris)
	const boxW = 108;
	const boxX = centerX - boxW / 2;

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(13);
	const namaText = String(bundle?.siswa?.nama_lengkap || '-').toUpperCase();
	const namaLines = doc.splitTextToSize(namaText, boxW - 8);
	const namaBoxH = namaLines.length > 1 ? 18.5 : 13;

	doc.text('Nama Peserta Didik :', centerX, 173 + oy, { align: 'center' });
	doc.setDrawColor(0, 0, 0);
	doc.setLineWidth(0.75);
	doc.rect(boxX, 176.5 + oy, boxW, namaBoxH);
	namaLines.forEach((line, idx) => {
		const textStartY = (namaLines.length > 1 ? 183.5 : 184.5) + oy + idx * 5.6;
		doc.text(line, centerX, textStartY, { align: 'center' });
	});

	const nisLabelY = 176.5 + oy + namaBoxH + 10;
	const nisBoxY = nisLabelY + 3.5;
	doc.text('NIS / NISN :', centerX, nisLabelY, { align: 'center' });
	doc.rect(boxX, nisBoxY, boxW, 13);
	doc.text(`${bundle?.siswa?.nis || '-'} / ${bundle?.siswa?.nisn || '-'}`, centerX, nisBoxY + 8, {
		align: 'center',
		maxWidth: boxW - 8,
	});

	// Footer Kementerian Resmi
	const footerLine2Y = layout.isA4Compensation
		? Math.min(layout.pageHeightMm - 12, 280 + oy)
		: layout.pageHeightMm - 20;
	const footerLine1Y = footerLine2Y - 7;
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(12);
	setSafeCharSpace(doc, 0.3);
	doc.text(resolveRaporCoverMinistry(sekolah), centerX, footerLine1Y, { align: 'center' });
	doc.setFontSize(11.5);
	doc.text('REPUBLIK INDONESIA', centerX, footerLine2Y, { align: 'center' });
	setSafeCharSpace(doc, 0);
}

function drawSchoolIdentitySheet(doc, sekolah, layout = DEFAULT_PDF_LAYOUT) {
	const centerX = layout.stdCenterX;
	const marginLeft = layout.stdMarginLeft;
	const oy = layout.offsetY;
	doc.setTextColor(0, 0, 0);

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(16);
	setSafeCharSpace(doc, 0.25);
	doc.text('RAPOR', centerX, 20 + oy, { align: 'center' });
	doc.setFontSize(14);
	doc.text(String(sekolah?.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH').toUpperCase(), centerX, 27.5 + oy, {
		align: 'center',
	});
	setSafeCharSpace(doc, 0);

	const rows = [
		{ label: 'Nama Satuan Pendidikan', value: String(sekolah?.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH').toUpperCase(), labelBold: true, valueBold: true },
		{ label: 'NPSN', value: sekolah?.npsn || '-', labelBold: true },
		{ label: 'NIS / NSS / NDS', value: sekolah?.nis_nss_nds || '-', labelBold: true },
		{ sectionHeader: true, label: 'ALAMAT' },
		{ label: 'Satuan Pendidikan', value: sekolah?.alamat || '-', indent: 5, rowGap: 1.0 },
		{ label: 'Kelurahan / Desa', value: sekolah?.kelurahan_desa || '-', indent: 5, rowGap: 1.0 },
		{ label: 'Kecamatan', value: sekolah?.kecamatan || '-', indent: 5, rowGap: 1.0 },
		{ label: 'Kota / Kabupaten', value: sekolah?.kota_kabupaten || '-', indent: 5, rowGap: 1.0 },
		{ label: 'Provinsi', value: sekolah?.provinsi || '-', indent: 5, rowGap: 1.6 },
		{ label: 'Website', value: sekolah?.website || '-', labelBold: true, valueColor: [30, 58, 138] },
		{ label: 'E-mail', value: sekolah?.email || '-', labelBold: true, valueColor: [30, 58, 138] },
	];

	drawKeyValueRows(doc, rows, {
		x: marginLeft,
		startY: 39 + oy,
		labelWidth: 61,
		colonWidth: 5,
		valueWidth: layout.stdContentW - 66,
		fontSize: 11,
		lineHeight: 5.0,
		rowGap: 2.2,
	});
}

function drawStudentBiodataSheet(doc, bundle, sekolah, { tempatRapor, layout = DEFAULT_PDF_LAYOUT }) {
	const bio = resolveStudentBiodataDisplay(bundle?.siswa);
	const centerX = layout.stdCenterX;
	const marginLeft = layout.stdMarginLeft;
	const oy = layout.offsetY;
	const tempatDisplay = formatBiodataTextTitleCase(tempatRapor || 'Kuala Gading', 'Kuala Gading');

	doc.setTextColor(0, 0, 0);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(12);
	setSafeCharSpace(doc, 0.25);
	doc.text('IDENTITAS PESERTA DIDIK', centerX, 17 + oy, { align: 'center' });
	setSafeCharSpace(doc, 0);

	const rows = [
		{ no: '1.', label: 'Nama Peserta Didik (Lengkap)', value: bio.namaLengkap, indent: 7, valueBold: true },
		{ no: '2.', label: 'Nomor Induk / NISN', value: bio.nisNisn, indent: 7 },
		{ no: '3.', label: 'Tempat Tanggal Lahir', value: bio.ttl, indent: 7 },
		{ no: '4.', label: 'Jenis Kelamin', value: bio.jenisKelamin, indent: 7 },
		{ no: '5.', label: 'Agama', value: bio.agama, indent: 7 },
		{ no: '6.', label: 'Status dalam Keluarga', value: bio.statusDalamKeluarga, indent: 7 },
		{ no: '7.', label: 'Anak ke', value: bio.anakKe, indent: 7 },
		{ no: '8.', label: 'Alamat Peserta Didik', value: bio.alamat, indent: 7 },
		{ no: '9.', label: 'Nomor Telepon', value: bio.teleponSiswa, indent: 7 },
		{ no: '10.', label: 'Sekolah Asal', value: bio.sekolahAsal, indent: 7 },
		{ no: '11.', label: 'Diterima di sekolah ini', value: '', indent: 7, showColon: false },
		{ label: 'Di kelas', value: bio.diterimaDiKelas, indent: 12 },
		{ label: 'Pada tanggal', value: bio.diterimaPadaTanggal, indent: 12 },
		{ no: '12.', label: 'Nama Orang Tua', value: '', indent: 7, showColon: false },
		{ label: 'a. Ayah', value: bio.namaAyah, indent: 12, valueBold: true },
		{ label: 'b. Ibu', value: bio.namaIbu, indent: 12, valueBold: true },
		{ no: '13.', label: 'Alamat Orang Tua', value: bio.alamatOrangTua, indent: 7 },
		{ label: 'Nomor Telepon Orang Tua', value: bio.teleponOrangTua, indent: 7 },
		{ no: '14.', label: 'Pekerjaan Orang Tua', value: '', indent: 7, showColon: false },
		{ label: 'a. Ayah', value: bio.pekerjaanAyah, indent: 12 },
		{ label: 'b. Ibu', value: bio.pekerjaanIbu, indent: 12 },
		{ no: '15.', label: 'Nama Wali Peserta Didik', value: bio.namaWali, indent: 7 },
		{ no: '16.', label: 'Alamat Wali Peserta Didik', value: bio.alamatWali, indent: 7 },
		{ label: 'Nomor Telpon Wali', value: bio.teleponWali, indent: 7 },
		{ no: '17.', label: 'Pekerjaan Wali Peserta Didik', value: bio.pekerjaanWali, indent: 7 },
	];

	const endRowsY = drawKeyValueRows(doc, rows, {
		x: marginLeft,
		startY: 25 + oy,
		labelWidth: 62,
		colonWidth: 4,
		valueWidth: layout.stdContentW - 70,
		fontSize: 9.5,
		lineHeight: 4.1,
		rowGap: 1.2,
	});

	// Kotak Foto 3x4 & TTD Kepala Sekolah menempel proporsional di bawah biodata
	const footerY = Math.min(endRowsY + 5, layout.pageHeightMm - 55);
	const photoX = marginLeft + 8.5;
	doc.setDrawColor(0, 0, 0);
	doc.setLineWidth(0.5);
	doc.setFillColor(249, 250, 251);
	doc.rect(photoX, footerY, 30, 40, 'FD');

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(8.5);
	doc.setTextColor(107, 114, 128);
	doc.text('Foto', photoX + 15, footerY + 18, { align: 'center' });
	doc.text('3 x 4 cm', photoX + 15, footerY + 23, { align: 'center' });

	doc.setTextColor(0, 0, 0);
	const signCenterX = layout.pageWidthMm - layout.stdMarginRight - 45;
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(10);
	doc.text(`${tempatDisplay}, ${bio.diterimaPadaTanggal}`, signCenterX, footerY + 6, {
		align: 'center',
	});
	doc.setFont('helvetica', 'bold');
	doc.text('Kepala Sekolah,', signCenterX, footerY + 11.5, { align: 'center' });

	doc.setFontSize(10.5);
	drawCenteredUnderlinedText(doc, sekolah?.nama_kepsek || '-', signCenterX, footerY + 33);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(9.5);
	doc.text(`NIP. ${sekolah?.nip_kepsek || '-'}`, signCenterX, footerY + 38, { align: 'center' });
}

function drawWaliSignatureOnly(doc, bundle, startY, { tempatRapor, tanggalRapor, layout = DEFAULT_PDF_LAYOUT }) {
	const signCenterX = layout.pageWidthMm - layout.fixedMarginRight - 33.5;
	doc.setTextColor(0, 0, 0);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(9.5);
	doc.text(`${tempatRapor || 'Kuala Gading'}, ${tanggalRapor || ''}`, signCenterX, startY, {
		align: 'center',
	});
	doc.setFont('helvetica', 'bold');
	doc.text('Wali Kelas,', signCenterX, startY + 4.3, { align: 'center' });

	drawCenteredUnderlinedText(doc, bundle?.kelas?.wali_nama || '-', signCenterX, startY + 18.8);
	doc.setFont('helvetica', 'normal');
	doc.text(`NIP. ${bundle?.kelas?.wali_nip || '-'}`, signCenterX, startY + 23.1, { align: 'center' });
}

/**
 * Memilih tahap auto-fit Lembar Penutup (`RAPOR_CLOSING_FIT_STEPS`) terbesar yang muat
 * pada halaman A4 PDF berdasarkan pengukuran teks nyata `jsPDF.splitTextToSize`.
 */
export function selectPdfClosingFitStep(
	doc,
	bundle,
	startY,
	{ semester = 1, autoFit = false, layout = DEFAULT_PDF_LAYOUT } = {}
) {
	if (!autoFit) {
		return {
			stepIndex: 0,
			step: RAPOR_CLOSING_FIT_STEPS[0],
			fits: true,
			extraEkskulPadY: 0,
			extraAbsensiPadY: 0,
			extraCatatanH: 0,
			extraGapMm: 0,
		};
	}

	const contentW = layout.fixedContentW;
	const availableHeightMm = Math.max(120, layout.pageHeightMm - layout.fixedBottomMargin - startY);
	const ekskulList = bundle?.ekstrakurikuler || [];
	const ekskulBody =
		ekskulList.length === 0
			? [['1.', '-', '-']]
			: ekskulList.map((ex, i) => {
					const predText = ex.predikat && ex.predikat !== '-' ? ex.predikat : '';
					const ketText = ex.keterangan && ex.keterangan !== '-' ? ex.keterangan : '';
					const summary = predText
						? `${predText}${ketText ? ` — ${ketText}` : ''}`
						: ketText || '-';
					return [`${i + 1}.`, ex.nama_kegiatan || ex.nama_ekskul || '-', summary];
			  });

	const catatanWali = String(
		bundle?.ketidakhadiran?.catatan_wali_kelas || bundle?.ketidakhadiran?.catatan || ''
	).trim();
	const isSem2 = Number(semester) === 2;
	const plenoDecision = bundle?.pleno_keputusan?.keputusan || '';
	const plenoNote = bundle?.pleno_keputusan?.catatan || '';
	const decisionText =
		plenoDecision || '(Keputusan kenaikan kelas / kelulusan belum ditetapkan di Pleno)';

	for (let i = 0; i < RAPOR_CLOSING_FIT_STEPS.length; i++) {
		const step = RAPOR_CLOSING_FIT_STEPS[i];
		const lineH = step.fs * PT_TO_MM * 1.28;
		const padH = step.pyMm * 2;

		let ekskulH = 2 + (lineH + padH); // title + header row
		ekskulBody.forEach((row) => {
			doc.setFontSize(step.fs);
			doc.setFont('helvetica', 'bold');
			const nameLines = doc.splitTextToSize(String(row[1] || '-'), Math.max(20, 54.5 - padH)).length;
			doc.setFont('helvetica', 'normal');
			const sumLines = doc.splitTextToSize(String(row[2] || '-'), Math.max(40, contentW - 64 - padH)).length;
			ekskulH += Math.max(nameLines, sumLines) * lineH + padH + 0.4;
		});

		const absensiH = 4 * (step.fs * PT_TO_MM * 1.22 + padH);

		const catatanFs = catatanWali.length > 220 ? Math.max(7.2, step.fs - 0.8) : step.fs;
		const catatanLineH = catatanFs * PT_TO_MM * 1.32;
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(catatanFs);
		const catatanLines = doc.splitTextToSize(catatanWali || '-', contentW - 5).length;
		const catatanBoxH = Math.max(catatanLineH + padH + 0.8, catatanLines * catatanLineH + padH + 0.8);
		const catatanH = 2 + catatanBoxH;

		let plenoH = 0;
		if (isSem2) {
			const plenoFs = Math.max(7.2, step.fs - 0.3);
			const plenoLineH = plenoFs * PT_TO_MM * 1.26;
			doc.setFont('helvetica', 'bold');
			doc.setFontSize(step.fs);
			const decLines = doc.splitTextToSize(decisionText, contentW - 5).length;
			doc.setFont('helvetica', 'italic');
			doc.setFontSize(Math.max(7, step.fs - 0.8));
			const noteLines = plenoNote
				? doc.splitTextToSize(`Catatan Pleno: ${plenoNote}`, contentW - 5).length
				: 0;
			plenoH = 11.5 + decLines * plenoLineH + (noteLines > 0 ? noteLines * plenoLineH + 1 : 0) + step.gapMm;
		}

		const signH = 8.6 + step.signGapMm + step.signSubGapMm + 8.6 + step.signGapMm;
		const totalH = ekskulH + step.gapMm + absensiH + step.gapMm + catatanH + step.gapMm + plenoH + signH;

		if (totalH <= availableHeightMm) {
			let extraEkskulPadY = 0;
			let extraAbsensiPadY = 0;
			let extraCatatanH = 0;
			let extraGapMm = 0;

			// Bila font normal 9.5pt masih menyisakan ruang cukup besar, lebarkan baris ekskul & kotak catatan secara seragam
			if (i === 0) {
				const freeMm = availableHeightMm - totalH - 4.2;
				if (freeMm >= 3) {
					const ekskulCount = Math.max(1, ekskulBody.length);
					const unitCount = ekskulCount + 1; // baris ekskul + kotak catatan wali kelas
					const stretchBudget = Math.min(unitCount * 11.8, freeMm * 0.75);
					const extraUnitH = stretchBudget / unitCount;

					extraEkskulPadY = Number((extraUnitH / 2).toFixed(2));
					if (extraEkskulPadY < 0.3) extraEkskulPadY = 0;

					extraCatatanH = Number((extraEkskulPadY * 2).toFixed(2));
					if (extraCatatanH < 0.6) extraCatatanH = 0;

					const absensiBudget = Math.min(3 * 4.2, freeMm * 0.1);
					extraAbsensiPadY = Number((absensiBudget / 3 / 2).toFixed(2));
					if (extraAbsensiPadY < 0.25) extraAbsensiPadY = 0;

					const usedMm =
						extraEkskulPadY * 2 * ekskulCount + extraCatatanH + extraAbsensiPadY * 2 * 3;
					const remainingMm = Math.max(0, freeMm - usedMm);
					extraGapMm = Number(Math.min(3.7, remainingMm / 4).toFixed(2));
					if (extraGapMm < 0.3) extraGapMm = 0;
				}
			}

			return {
				stepIndex: i,
				step,
				fits: true,
				extraEkskulPadY,
				extraAbsensiPadY,
				extraCatatanH,
				extraGapMm,
			};
		}
	}

	const lastIdx = RAPOR_CLOSING_FIT_STEPS.length - 1;
	return {
		stepIndex: lastIdx,
		step: RAPOR_CLOSING_FIT_STEPS[lastIdx],
		fits: false,
		extraEkskulPadY: 0,
		extraAbsensiPadY: 0,
		extraCatatanH: 0,
		extraGapMm: 0,
	};
}

function drawClosingSections(
	doc,
	bundle,
	sekolah,
	startY,
	{ semester, tempatRapor, tanggalRapor, autoFit = false, layout = DEFAULT_PDF_LAYOUT }
) {
	const marginLeft = layout.fixedMarginLeft;
	const marginRight = layout.fixedMarginRight;
	const contentW = layout.fixedContentW;
	let y = startY;

	const { step, extraEkskulPadY, extraAbsensiPadY, extraCatatanH, extraGapMm } =
		selectPdfClosingFitStep(doc, bundle, startY, { semester, autoFit, layout });
	const bodyFs = step.fs;
	const cellPad = step.pyMm;
	const sectionGap = step.gapMm + extraGapMm;

	const ekskulList = bundle?.ekstrakurikuler || [];
	const catatanWali = String(
		bundle?.ketidakhadiran?.catatan_wali_kelas || bundle?.ketidakhadiran?.catatan || ''
	).trim();
	const isSem2 = Number(semester) === 2;
	const plenoDecision = bundle?.pleno_keputusan?.keputusan || '';
	const plenoNote = bundle?.pleno_keputusan?.catatan || '';

	// 1. Kegiatan Ekstrakurikuler
	doc.setTextColor(0, 0, 0);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(bodyFs);
	doc.text('KEGIATAN EKSTRAKURIKULER', marginLeft, y);
	y += 2;

	const ekskulBody =
		ekskulList.length === 0
			? [['1.', '-', '-']]
			: ekskulList.map((ex, i) => {
					const predText = ex.predikat && ex.predikat !== '-' ? ex.predikat : '';
					const ketText = ex.keterangan && ex.keterangan !== '-' ? ex.keterangan : '';
					const summary = predText
						? `${predText}${ketText ? ` — ${ketText}` : ''}`
						: ketText || '-';
					return [`${i + 1}.`, ex.nama_kegiatan || ex.nama_ekskul || '-', summary];
			  });

	autoTable(doc, {
		startY: y,
		margin: { left: marginLeft, right: marginRight },
		tableWidth: contentW,
		head: [['No', 'Nama Kegiatan Ekstrakurikuler', 'Predikat & Keterangan']],
		body: ekskulBody,
		theme: 'grid',
		styles: {
			font: 'helvetica',
			fontSize: bodyFs,
			textColor: [0, 0, 0],
			lineColor: [0, 0, 0],
			lineWidth: 0.3,
			cellPadding: Number((cellPad + extraEkskulPadY).toFixed(2)),
			valign: 'middle',
			overflow: 'linebreak',
		},
		headStyles: {
			fillColor: [243, 244, 246],
			textColor: [0, 0, 0],
			fontStyle: 'bold',
			halign: 'center',
			cellPadding: cellPad,
		},
		columnStyles: {
			0: { cellWidth: 9.5, halign: 'center' },
			1: { cellWidth: 54.5, fontStyle: 'bold' },
			2: { cellWidth: contentW - 64 },
		},
	});

	y = (doc.lastAutoTable?.finalY || y + 18) + sectionGap;

	// 2. Ketidakhadiran
	autoTable(doc, {
		startY: y,
		margin: { left: marginLeft, right: marginRight },
		tableWidth: 69,
		head: [[{ content: 'Ketidakhadiran', colSpan: 3, styles: { halign: 'center' } }]],
		body: [
			['Sakit', String(bundle?.ketidakhadiran?.sakit || 0), 'Hari'],
			['Izin', String(bundle?.ketidakhadiran?.izin || 0), 'Hari'],
			[
				'Tanpa Keterangan',
				String(bundle?.ketidakhadiran?.tanpa_keterangan ?? bundle?.ketidakhadiran?.alpa ?? 0),
				'Hari',
			],
		],
		theme: 'grid',
		styles: {
			font: 'helvetica',
			fontSize: bodyFs,
			textColor: [0, 0, 0],
			lineColor: [0, 0, 0],
			lineWidth: 0.3,
			cellPadding: Number((Math.max(0.7, cellPad - 0.1) + extraAbsensiPadY).toFixed(2)),
			valign: 'middle',
		},
		headStyles: {
			fillColor: [243, 244, 246],
			textColor: [0, 0, 0],
			fontStyle: 'bold',
			cellPadding: Math.max(0.7, cellPad - 0.1),
		},
		columnStyles: {
			0: { cellWidth: 38.5, fontStyle: 'bold' },
			1: { cellWidth: 14.5, halign: 'center', fontStyle: 'bold' },
			2: { cellWidth: 16, halign: 'center' },
		},
	});

	y = (doc.lastAutoTable?.finalY || y + 22) + sectionGap;

	// 3. Catatan Wali Kelas
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(bodyFs);
	doc.text('CATATAN WALI KELAS', marginLeft, y);
	y += 2;

	const catatanFontSize = catatanWali.length > 220 ? Math.max(7.2, bodyFs - 0.8) : bodyFs;
	const catatanLineH = catatanFontSize * PT_TO_MM * 1.32;
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(catatanFontSize);
	const catatanLines = doc.splitTextToSize(catatanWali || '-', contentW - 5);
	const catatanBoxH =
		Math.max(catatanLineH + cellPad * 2 + 0.8, catatanLines.length * catatanLineH + cellPad * 2 + 0.8) +
		extraCatatanH;

	doc.setDrawColor(0, 0, 0);
	doc.setLineWidth(0.3);
	doc.roundedRect(marginLeft, y, contentW, catatanBoxH, 1.2, 1.2);
	const catatanCapH = catatanFontSize * PT_TO_MM * 0.72;
	const catatanVisualH = Math.max(0, catatanLines.length - 1) * catatanLineH + catatanCapH;
	const catatanStartY = y + (catatanBoxH - catatanVisualH) / 2 + catatanCapH;
	catatanLines.forEach((line, idx) => {
		doc.text(line, marginLeft + 2.5, catatanStartY + idx * catatanLineH);
	});
	y += catatanBoxH + sectionGap;

	// 4. Keputusan Pleno Kenaikan Kelas / Kelulusan (Khusus Semester 2)
	if (isSem2) {
		const decisionText =
			plenoDecision || '(Keputusan kenaikan kelas / kelulusan belum ditetapkan di Pleno)';
		const plenoFs = Math.max(7.2, bodyFs - 0.3);
		const plenoLineH = plenoFs * PT_TO_MM * 1.26;
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(bodyFs);
		const decisionLines = doc.splitTextToSize(decisionText, contentW - 5);
		const noteFs = Math.max(7, bodyFs - 0.8);
		doc.setFont('helvetica', 'italic');
		doc.setFontSize(noteFs);
		const noteLines = plenoNote
			? doc.splitTextToSize(`Catatan Pleno: ${plenoNote}`, contentW - 5)
			: [];
		const plenoBoxH =
			11.5 + decisionLines.length * plenoLineH + (noteLines.length > 0 ? noteLines.length * plenoLineH + 1 : 0);

		doc.roundedRect(marginLeft, y, contentW, plenoBoxH, 1.2, 1.2);
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(bodyFs);
		doc.text('KEPUTUSAN :', marginLeft + 2.5, y + 4.3);

		doc.setFont('helvetica', 'normal');
		doc.setFontSize(plenoFs);
		doc.text(
			'Berdasarkan pencapaian kompetensi pada semester ke-1 dan ke-2, peserta didik ditetapkan :',
			marginLeft + 2.5,
			y + 8.8
		);

		doc.setFont('helvetica', 'bold');
		doc.setFontSize(bodyFs);
		decisionLines.forEach((line, idx) => {
			doc.text(line, marginLeft + 2.5, y + 13.3 + idx * plenoLineH);
		});

		if (noteLines.length > 0) {
			doc.setFont('helvetica', 'italic');
			doc.setFontSize(noteFs);
			const noteStartY = y + 13.3 + decisionLines.length * plenoLineH + 1;
			noteLines.forEach((line, idx) => {
				doc.text(line, marginLeft + 2.5, noteStartY + idx * plenoLineH);
			});
		}

		y += plenoBoxH + sectionGap;
	}

	// 5. Blok 3 Tanda Tangan Resmi (Kepala Sekolah selalu di bawah baris NIP Wali Kelas)
	const remainingForSign = layout.pageHeightMm - layout.fixedBottomMargin - y;
	const signGapTop = autoFit
		? Math.min(step.signGapMm, remainingForSign < 48 ? 11 : step.signGapMm)
		: remainingForSign < 48
		? 12
		: 14.5;

	const leftSignX = marginLeft + 35;
	const rightSignX = layout.pageWidthMm - marginRight - 35;
	const centerSignX = layout.fixedCenterX;

	doc.setFontSize(bodyFs);
	doc.setFont('helvetica', 'bold');
	doc.text('Mengetahui,', leftSignX, y, { align: 'center' });
	doc.text('Orang Tua / Wali,', leftSignX, y + 4.3, { align: 'center' });
	doc.setLineWidth(0.3);
	doc.line(leftSignX - 23, y + 4.3 + signGapTop, leftSignX + 23, y + 4.3 + signGapTop);

	doc.setFont('helvetica', 'normal');
	doc.text(`${tempatRapor || 'Kuala Gading'}, ${tanggalRapor || ''}`, rightSignX, y, { align: 'center' });
	doc.setFont('helvetica', 'bold');
	doc.text('Wali Kelas,', rightSignX, y + 4.3, { align: 'center' });
	drawCenteredUnderlinedText(doc, bundle?.kelas?.wali_nama || '-', rightSignX, y + 4.3 + signGapTop);
	doc.setFont('helvetica', 'normal');
	const waliNipY = y + 8.6 + signGapTop;
	doc.text(`NIP. ${bundle?.kelas?.wali_nip || '-'}`, rightSignX, waliNipY, { align: 'center' });

	const kepsekGap = autoFit
		? Math.min(step.signSubGapMm, remainingForSign < 56 ? 5 : step.signSubGapMm)
		: remainingForSign < 58
		? 5.5
		: 8;
	const kepsekY = waliNipY + kepsekGap;
	doc.setFont('helvetica', 'bold');
	doc.text('Mengetahui,', centerSignX, kepsekY, { align: 'center' });
	doc.text(`Kepala ${sekolah?.nama_sekolah || 'Sekolah'},`, centerSignX, kepsekY + 4.3, {
		align: 'center',
	});
	drawCenteredUnderlinedText(doc, sekolah?.nama_kepsek || '-', centerSignX, kepsekY + 4.3 + signGapTop);
	doc.setFont('helvetica', 'normal');
	doc.text(`NIP. ${sekolah?.nip_kepsek || '-'}`, centerSignX, kepsekY + 8.6 + signGapTop, {
		align: 'center',
	});
}

function drawGradeSheet(
	doc,
	bundle,
	sekolah,
	page,
	pIdx,
	{ semester, semesterLabel, tahunAjaran, tempatRapor, tanggalRapor, renderClosingInline, layout = DEFAULT_PDF_LAYOUT }
) {
	const marginLeft = layout.fixedMarginLeft;
	const marginRight = layout.fixedMarginRight;
	const contentW = layout.fixedContentW;
	const headerEndY = drawStudentRunningHeader(doc, bundle, sekolah, {
		semesterLabel,
		tahunAjaran,
		showTitle: pIdx === 0,
		layout,
	});

	const closingContext = {
		ekskuls: bundle?.ekstrakurikuler || [],
		catatan: bundle?.ketidakhadiran?.catatan_wali_kelas || bundle?.ketidakhadiran?.catatan || '',
		semester,
		hasPleno: Number(semester) === 2,
	};
	const footerReservedMm = renderClosingInline
		? Math.max(115, estimateClosingBlockHeightMm(closingContext) + 8)
		: 28;
	const availableTableHeightMm = Math.max(
		45,
		layout.pageHeightMm - (layout.fixedBottomMargin + 1) - headerEndY - footerReservedMm
	);

	const subjects = page?.items || [];
	const colWidths = layout.colWidths;
	const fit = selectPdfGradeFitStep(doc, subjects, availableTableHeightMm, colWidths);

	const bodyRows =
		subjects.length === 0
			? [[{ content: 'Belum ada data mata pelajaran pada kelas ini.', colSpan: 4, styles: { halign: 'center', fontStyle: 'italic', textColor: [107, 114, 128] } }]]
			: subjects.map((m, idx) => [
					`${(page?.startNumber || 1) + idx}.`,
					m?.nama_mapel || m?.nama || '-',
					m?.nilai !== undefined && m?.nilai !== null ? String(m.nilai) : '-',
					String(m?.capaian || '-'),
			  ]);

	autoTable(doc, {
		startY: headerEndY,
		margin: { left: marginLeft, right: marginRight, bottom: layout.fixedBottomMargin },
		tableWidth: contentW,
		head: [['No', 'Mata Pelajaran', 'Nilai\nAkhir', 'Capaian Kompetensi']],
		body: bodyRows,
		theme: 'grid',
		rowPageBreak: 'avoid',
		styles: {
			font: 'helvetica',
			fontSize: fit.step.fs,
			textColor: [0, 0, 0],
			lineColor: [0, 0, 0],
			lineWidth: 0.3,
			cellPadding: { top: fit.padY, bottom: fit.padY, left: 1.8, right: 1.8 },
			valign: 'middle',
			overflow: 'linebreak',
		},
		headStyles: {
			fillColor: [243, 244, 246],
			textColor: [0, 0, 0],
			fontSize: 9.5,
			fontStyle: 'bold',
			halign: 'center',
			cellPadding: { top: 2.2, bottom: 2.2, left: 1.5, right: 1.5 },
		},
		columnStyles: {
			0: { cellWidth: colWidths.no, halign: 'center', fontStyle: 'bold', fontSize: 9.5 },
			1: {
				cellWidth: colWidths.mapel,
				fontStyle: 'bold',
				fontSize: fit.step.mapelFs,
				cellPadding: { top: fit.padY, bottom: fit.padY, left: 1.6, right: 1.6 },
			},
			2: { cellWidth: colWidths.nilai, halign: 'center', fontStyle: 'bold', fontSize: 10 },
			3: { cellWidth: colWidths.capaian, halign: 'left' },
		},
		willDrawCell: (data) => {
			if (subjects.length > 0 && data.section === 'body' && data.column.index === 3) {
				data.cell._rawCapaian = String(data.cell.raw || '-');
				data.cell.text = [];
			}
		},
		didDrawCell: (data) => {
			if (data.section === 'body' && data.column.index === 3 && data.cell._rawCapaian) {
				const fs = data.cell.styles?.fontSize || fit.step.fs;
				const lhf = 1.28;
				const lineH = fs * PT_TO_MM * lhf;
				const padL = typeof data.cell.padding === 'function' ? data.cell.padding('left') : 1.8;
				const padR = typeof data.cell.padding === 'function' ? data.cell.padding('right') : 1.8;
				const usableW = Math.max(20, data.cell.width - padL - padR);
				const paras = data.cell._rawCapaian.split(/\r?\n/);

				doc.setFont('helvetica', 'normal');
				doc.setFontSize(fs);
				doc.setTextColor(0, 0, 0);

				let totalLines = 0;
				const paraLines = paras.map((p) => {
					const textPara = p || ' ';
					const lines = doc.splitTextToSize(textPara, usableW);
					totalLines += lines.length;
					return { textPara, lines };
				});

				const capH = fs * PT_TO_MM * 0.72;
				const visualBlockH = Math.max(0, totalLines - 1) * lineH + capH;
				let curY = data.cell.y + (data.cell.height - visualBlockH) / 2 + capH;

				paraLines.forEach(({ textPara, lines }) => {
					doc.text(textPara, data.cell.x + padL, curY, {
						maxWidth: usableW,
						align: 'justify',
						lineHeightFactor: lhf,
					});
					curY += lines.length * lineH;
				});
			}
		},
	});

	const afterTableY = (doc.lastAutoTable?.finalY || headerEndY + 30) + 5;
	if (renderClosingInline) {
		drawClosingSections(doc, bundle, sekolah, afterTableY, {
			semester,
			tempatRapor,
			tanggalRapor,
			layout,
		});
	} else {
		drawWaliSignatureOnly(doc, bundle, afterTableY, { tempatRapor, tanggalRapor, layout });
	}
}

function drawClosingSheet(
	doc,
	bundle,
	sekolah,
	{ semester, semesterLabel, tahunAjaran, tempatRapor, tanggalRapor, layout = DEFAULT_PDF_LAYOUT }
) {
	const headerEndY = drawStudentRunningHeader(doc, bundle, sekolah, {
		semesterLabel,
		tahunAjaran,
		showTitle: false,
		layout,
	});
	drawClosingSections(doc, bundle, sekolah, headerEndY, {
		semester,
		tempatRapor,
		tanggalRapor,
		autoFit: true,
		layout,
	});
}

/**
 * Merender seluruh lembar rapor aktif ke dalam instance `jsPDF` ukuran 216mm x 300mm Portrait
 * (atau A4 210mm x 297mm terkompensasi bila `paperMode = 'a4_216'`).
 * Dipisahkan dari `generateRaporPDF` agar mudah diuji secara deterministik di Jest.
 */
export function renderRaporPdfDoc(
	doc,
	{
		bundles = [],
		sekolah = {},
		semester = 1,
		semesterLabel = '1 (Ganjil)',
		tahunAjaran = '2026/2027',
		tempatRapor = 'Kuala Gading',
		tanggalRapor = '',
		activeSheet = 'semua',
		logoDataUrl = DEFAULT_LOGO_KIRI,
		logoAspect = 1,
		paperMode = RAPOR_PAPER_MODES.NATIVE_216X300,
		offsetXMm = DEFAULT_A4_OFFSET_X_MM,
		offsetYMm = DEFAULT_A4_OFFSET_Y_MM,
	} = {}
) {
	if (typeof doc.setLineHeightFactor === 'function') {
		doc.setLineHeightFactor(1.28);
	}

	const geo = resolveRaporPageGeometry({ paperMode, offsetXMm, offsetYMm });
	const layout = buildPdfLayout(geo);

	const showCover = activeSheet === 'semua' || activeSheet === 'cover';
	const showSekolah = activeSheet === 'semua' || activeSheet === 'sekolah';
	const showBiodata = activeSheet === 'semua' || activeSheet === 'biodata';
	const showNilai = activeSheet === 'semua' || activeSheet === 'semester' || activeSheet === 'nilai';
	const showEkskulOnly = activeSheet === 'ekskul';
	const includeClosing = activeSheet === 'semua' || activeSheet === 'semester';

	let sheetCount = 0;
	const pushSheet = (drawFn) => {
		if (sheetCount > 0) {
			doc.addPage(layout.pageFormat, 'portrait');
		}
		sheetCount += 1;
		drawFn();
	};

	(bundles || []).forEach((bundle) => {
		const closingContext = {
			ekskuls: bundle?.ekstrakurikuler || [],
			catatan: bundle?.ketidakhadiran?.catatan_wali_kelas || bundle?.ketidakhadiran?.catatan || '',
			semester,
			hasPleno: Number(semester) === 2,
		};
		const { subjectPages, splitClosingToNewPage } = paginateRaporSubjects(
			bundle?.mapel_scores || [],
			{ maxPerPage: 6, closingContext }
		);

		if (showCover) {
			pushSheet(() => drawCoverSheet(doc, bundle, sekolah, { logoDataUrl, logoAspect, layout }));
		}
		if (showSekolah) {
			pushSheet(() => drawSchoolIdentitySheet(doc, sekolah, layout));
		}
		if (showBiodata) {
			pushSheet(() => drawStudentBiodataSheet(doc, bundle, sekolah, { tempatRapor, layout }));
		}
		if (showNilai) {
			subjectPages.forEach((page, pIdx) => {
				const isLastSubjectPage = pIdx === subjectPages.length - 1;
				const renderClosingInline = includeClosing && isLastSubjectPage && !splitClosingToNewPage;
				pushSheet(() =>
					drawGradeSheet(doc, bundle, sekolah, page, pIdx, {
						semester,
						semesterLabel,
						tahunAjaran,
						tempatRapor,
						tanggalRapor,
						renderClosingInline,
						layout,
					})
				);
			});

			if (includeClosing && splitClosingToNewPage) {
				pushSheet(() =>
					drawClosingSheet(doc, bundle, sekolah, {
						semester,
						semesterLabel,
						tahunAjaran,
						tempatRapor,
						tanggalRapor,
						layout,
					})
				);
			}
		}
		if (showEkskulOnly) {
			pushSheet(() =>
				drawClosingSheet(doc, bundle, sekolah, {
					semester,
					semesterLabel,
					tahunAjaran,
					tempatRapor,
					tanggalRapor,
					layout,
				})
			);
		}
	});

	return sheetCount;
}

async function resolveLogoAsset(rawSrc) {
	const candidate = String(rawSrc || '').trim() || DEFAULT_LOGO_KIRI;
	let dataUrl = candidate;

	if (!dataUrl.startsWith('data:image') && typeof fetch === 'function') {
		try {
			const res = await fetch(candidate);
			if (res.ok) {
				const blob = await res.blob();
				dataUrl = await new Promise((resolve) => {
					const reader = new FileReader();
					reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : DEFAULT_LOGO_KIRI);
					reader.onerror = () => resolve(DEFAULT_LOGO_KIRI);
					reader.readAsDataURL(blob);
				});
			} else {
				dataUrl = DEFAULT_LOGO_KIRI;
			}
		} catch {
			dataUrl = DEFAULT_LOGO_KIRI;
		}
	}

	if (!dataUrl.startsWith('data:image')) {
		dataUrl = DEFAULT_LOGO_KIRI;
	}

	let aspect = 1;
	if (typeof Image !== 'undefined') {
		aspect = await new Promise((resolve) => {
			let settled = false;
			const finish = (val) => {
				if (!settled) {
					settled = true;
					resolve(val);
				}
			};
			const timer = setTimeout(() => finish(1), 800);
			try {
				const img = new Image();
				img.onload = () => {
					clearTimeout(timer);
					const ratio = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
					finish(ratio > 0 ? ratio : 1);
				};
				img.onerror = () => {
					clearTimeout(timer);
					finish(1);
				};
				img.src = dataUrl;
			} catch {
				clearTimeout(timer);
				finish(1);
			}
		});
	}

	return { logoDataUrl: dataUrl, logoAspect: aspect };
}

/**
 * Menghasilkan file PDF resmi (216mm x 300mm Portrait) dan membuka tab preview PDF (`action = 'open'`)
 * atau mengunduhnya langsung (`action = 'download'`).
 */
export async function generateRaporPDF({
	bundles = [],
	sekolah = {},
	semester = 1,
	semesterLabel = '1 (Ganjil)',
	tahunAjaran = '2026/2027',
	tempatRapor = 'Kuala Gading',
	tanggalRapor = '',
	activeSheet = 'semua',
	action = 'open',
	paperMode = RAPOR_PAPER_MODES.NATIVE_216X300,
	offsetXMm = DEFAULT_A4_OFFSET_X_MM,
	offsetYMm = DEFAULT_A4_OFFSET_Y_MM,
} = {}) {
	if (!Array.isArray(bundles) || bundles.length === 0) {
		throw new Error('Tidak ada data siswa yang dapat dicetak ke PDF.');
	}

	const geo = resolveRaporPageGeometry({ paperMode, offsetXMm, offsetYMm });
	const { logoDataUrl, logoAspect } = await resolveLogoAsset(sekolah?.logo_kiri);
	const doc = new jsPDF({
		orientation: 'portrait',
		unit: 'mm',
		format: [geo.pageWidthMm, geo.pageHeightMm],
		compress: true,
	});

	renderRaporPdfDoc(doc, {
		bundles,
		sekolah,
		semester,
		semesterLabel,
		tahunAjaran,
		tempatRapor,
		tanggalRapor,
		activeSheet,
		logoDataUrl,
		logoAspect,
		paperMode,
		offsetXMm,
		offsetYMm,
	});

	const filename = resolveRaporFilename({ bundles, activeSheet, semester, tahunAjaran });
	const docTitle = buildRaporDocumentTitle({ bundles, activeSheet, semester, tahunAjaran });
	if (typeof doc.setProperties === 'function') {
		doc.setProperties({ title: docTitle });
	}

	if (action === 'download') {
		doc.save(filename);
		return { filename, action: 'download' };
	}

	if (typeof window !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
		const blob = doc.output('blob');
		const blobUrl = URL.createObjectURL(blob);
		const win = window.open(`${blobUrl}#view=Fit`, '_blank');
		setTimeout(() => {
			try {
				URL.revokeObjectURL(blobUrl);
			} catch {
				// abaikan
			}
		}, 60000);
		if (!win) {
			doc.save(filename);
			return { filename, action: 'download_fallback' };
		}
		return { filename, action: 'open' };
	}

	doc.save(filename);
	return { filename, action: 'download' };
}
