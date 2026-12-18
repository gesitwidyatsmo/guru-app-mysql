-- ==============================================================================
-- MIGRATION: Deduplikasi & Pembaruan Bank Template Catatan Wali Kelas
-- Tujuan:
-- 1. Menghapus baris duplikat pada `master_template_catatan` (menyisakan id terkecil)
-- 2. Menambahkan UNIQUE INDEX pada (LOWER(TRIM(kategori)), LOWER(TRIM(judul)))
--    agar seed/insert tidak pernah mengganda lagi
-- 3. Memperbarui redaksi template bawaan agar selaras dengan pedoman Dinas Pendidikan
--    (Kurikulum Merdeka / Profil Pelajar Pancasila) & kekhasan pesantren
-- ==============================================================================

DO $$
BEGIN
    IF to_regclass('public.master_template_catatan') IS NOT NULL THEN
        -- 1. Bersihkan data duplikat berdasarkan kategori & judul (case-insensitive)
        DELETE FROM public.master_template_catatan a
        USING public.master_template_catatan b
        WHERE a.id > b.id
          AND LOWER(TRIM(a.kategori)) = LOWER(TRIM(b.kategori))
          AND LOWER(TRIM(a.judul)) = LOWER(TRIM(b.judul));

        -- 2. Buat unique index agar ON CONFLICT DO NOTHING bekerja efektif
        CREATE UNIQUE INDEX IF NOT EXISTS uq_master_template_catatan_kat_judul
            ON public.master_template_catatan (LOWER(TRIM(kategori)), LOWER(TRIM(judul)));

        -- 3. Perbarui 4 template bawaan lama jika masih memakai kategori/redaksi lama
        UPDATE public.master_template_catatan
        SET kategori = 'Prestasi & Akademik',
            isi_catatan = 'Ananda menunjukkan capaian akademik yang sangat baik dan aktif berpartisipasi dalam pembelajaran. Terus kembangkan rasa ingin tahu, daya nalar kritis, serta sikap rendah hati.',
            urutan = 2
        WHERE LOWER(TRIM(kategori)) = 'prestasi'
          AND LOWER(TRIM(judul)) = 'prestasi akademik unggul';

        UPDATE public.master_template_catatan
        SET kategori = 'Motivasi & Pendampingan',
            judul = 'Dorongan Fokus & Pendampingan Belajar',
            isi_catatan = 'Ananda memiliki potensi yang dapat terus dikembangkan. Perbanyak mengulang materi pelajaran dan jangan ragu bertanya kepada guru, serta perlu pendampingan bersama antara sekolah dan orang tua.',
            urutan = 6
        WHERE LOWER(TRIM(kategori)) = 'motivasi'
          AND LOWER(TRIM(judul)) = 'dorongan keaktifan belajar';

        UPDATE public.master_template_catatan
        SET kategori = 'Kemandirian & Kedisiplinan',
            judul = 'Penguatan Kedisiplinan & Tanggung Jawab',
            isi_catatan = 'Ananda memiliki potensi belajar yang baik. Dengan meningkatkan kedisiplinan waktu, keteraturan kehadiran, serta kemandirian dalam menyelesaikan tugas, capaian belajar Ananda akan semakin optimal.',
            urutan = 4
        WHERE LOWER(TRIM(kategori)) = 'kedisiplinan'
          AND LOWER(TRIM(judul)) = 'pembinaan kehadiran & tata tertib';

        UPDATE public.master_template_catatan
        SET kategori = 'Spiritual & Akhlak',
            judul = 'Penguatan Akhlak & Ibadah Santri',
            isi_catatan = 'Ananda menunjukkan sikap santun, berakhlak mulia, serta konsisten dalam menjalankan ibadah dan kegiatan keagamaan. Pertahankan keteladanan ini baik di lingkungan sekolah, asrama, maupun keluarga.',
            urutan = 1
        WHERE LOWER(TRIM(kategori)) = 'spiritual'
          AND LOWER(TRIM(judul)) IN ('penguatan akhlak & ibadah', 'penguatan akhlak & ibadah santri');

        -- 4. Pastikan seluruh 7 template standar Dinas Pendidikan tersedia (tanpa duplikasi)
        INSERT INTO public.master_template_catatan (kategori, judul, isi_catatan, urutan)
        VALUES
            ('Spiritual & Akhlak', 'Penguatan Akhlak & Ibadah Santri', 'Ananda menunjukkan sikap santun, berakhlak mulia, serta konsisten dalam menjalankan ibadah dan kegiatan keagamaan. Pertahankan keteladanan ini baik di lingkungan sekolah, asrama, maupun keluarga.', 1),
            ('Prestasi & Akademik', 'Prestasi Akademik Unggul', 'Ananda menunjukkan capaian akademik yang sangat baik dan aktif berpartisipasi dalam pembelajaran. Terus kembangkan rasa ingin tahu, daya nalar kritis, serta sikap rendah hati.', 2),
            ('Prestasi & Akademik', 'Konsistensi Belajar & Bernalar Kritis', 'Perkembangan belajar Ananda sangat konsisten di berbagai mata pelajaran. Pertahankan semangat belajar, ketekunan berdiskusi, dan kreativitas untuk meraih prestasi yang lebih tinggi.', 3),
            ('Kemandirian & Kedisiplinan', 'Penguatan Kedisiplinan & Tanggung Jawab', 'Ananda memiliki potensi belajar yang baik. Dengan meningkatkan kedisiplinan waktu, keteraturan kehadiran, serta kemandirian dalam menyelesaikan tugas, capaian belajar Ananda akan semakin optimal.', 4),
            ('Sosial & Gotong Royong', 'Kolaborasi & Kepedulian Sosial', 'Ananda mampu bekerja sama dengan baik, peduli terhadap teman, dan aktif berkontribusi dalam kegiatan kelas. Terus kembangkan jiwa kepemimpinan serta sikap saling menghargai.', 5),
            ('Motivasi & Pendampingan', 'Dorongan Fokus & Pendampingan Belajar', 'Ananda memiliki potensi yang dapat terus dikembangkan. Perbanyak mengulang materi pelajaran dan jangan ragu bertanya kepada guru, serta perlu pendampingan bersama antara sekolah dan orang tua.', 6),
            ('Kenaikan & Kelulusan', 'Apresiasi Akhir Tahun Ajaran', 'Selamat atas pencapaian Ananda selama satu tahun ajaran ini. Terus jaga semangat belajar, kedisiplinan, dan akhlak terpuji sebagai bekal untuk melangkah ke jenjang berikutnya.', 7)
        ON CONFLICT DO NOTHING;

        -- 5. Sinkronkan salinan app_settings jika ada agar langsung bersih
        IF to_regclass('public.app_settings') IS NOT NULL THEN
            UPDATE public.app_settings
            SET value = (
                SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.urutan ASC, t.id ASC), '[]'::jsonb)
                FROM public.master_template_catatan t
            ),
            updated_at = NOW()
            WHERE key = 'master_template_catatan';
        END IF;
    END IF;
END $$;

-- Wajib GRANT Permissions sesuai aturan AGENTS.md
GRANT SELECT, INSERT, UPDATE, DELETE ON public.master_template_catatan TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
