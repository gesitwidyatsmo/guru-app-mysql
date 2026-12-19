import { Plus_Jakarta_Sans, Geist_Mono } from 'next/font/google';
import './globals.css';
import StyledComponentsRegistry from '@/lib/registry';
import IdleTimerWrapper from './components/IdleTimerWrapper';
import KbmBlocker from './components/KbmBlocker';
import PwaInstallPrompt from './components/PwaInstallPrompt';
import BottomNavigation from './components/BottomNavigation';
import { AcademicProvider } from '@/context/AcademicContext';
import { getSchoolBranding } from '@/lib/schoolBranding';
import { resolveSchoolBrandingDisplay } from '@/lib/jenjangUtils';

const plusJakartaSans = Plus_Jakarta_Sans({
	variable: '--font-plus-jakarta-sans',
	subsets: ['latin'],
});

const geistMono = Geist_Mono({
	variable: '--font-geist-mono',
	subsets: ['latin'],
});

export async function generateMetadata() {
	const branding = await getSchoolBranding();
	const { fullName, shortName, description } = resolveSchoolBrandingDisplay(branding);

	return {
		title: {
			default: fullName,
			template: `%s | ${shortName}`,
		},
		description,
		manifest: '/manifest.json',
		openGraph: {
			type: 'website',
			locale: 'id_ID',
			title: fullName,
			siteName: fullName,
			description,
			images: [
				{
					url: '/api/app-icon',
					alt: `Logo ${fullName}`,
				},
			],
		},
		twitter: {
			card: 'summary',
			title: fullName,
			description,
			images: ['/api/app-icon'],
		},
		icons: {
			icon: [
				{ url: '/api/app-icon?size=192&purpose=any&v=2', sizes: '192x192', type: 'image/png' },
				{ url: '/api/app-icon?size=512&purpose=any&v=2', sizes: '512x512', type: 'image/png' },
			],
			apple: [
				{ url: '/api/app-icon?size=180&purpose=apple&v=2', sizes: '180x180', type: 'image/png' },
			],
			shortcut: '/api/app-icon?size=192&purpose=any&v=2',
		},
		appleWebApp: {
			capable: true,
			statusBarStyle: 'black-translucent',
			title: shortName,
			startupImage: [
				{ url: '/ios/1024.png', media: '(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3)' },
				{ url: '/ios/1024.png', media: '(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3)' },
				{ url: '/ios/512.png', media: '(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2)' },
				{ url: '/ios/1024.png', media: '(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2)' },
			],
		},
	};
}

export const viewport = {
	themeColor: '#E8451A',
	width: 'device-width',
	initialScale: 1,
	maximumScale: 1,
};

export default async function RootLayout({ children }) {
	const branding = await getSchoolBranding();
	const { fullName, shortName } = resolveSchoolBrandingDisplay(branding);
	const websiteJsonLd = {
		'@context': 'https://schema.org',
		'@type': 'WebSite',
		name: fullName,
		alternateName: shortName !== fullName ? shortName : undefined,
	};

	return (
		<html lang='id'>
			<head>
				<link rel='icon' href='/api/app-icon?size=192&purpose=any&v=2' sizes='192x192' type='image/png' />
				<link rel='apple-touch-icon' href='/api/app-icon?size=180&purpose=apple&v=2' sizes='180x180' />
				<script
					type='application/ld+json'
					dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
				/>
			</head>
			<body className={`${plusJakartaSans.variable} ${geistMono.variable} antialiased`}>
				<AcademicProvider>
					<IdleTimerWrapper>
						<StyledComponentsRegistry>
							{children}
							<BottomNavigation />
							<KbmBlocker />
							<PwaInstallPrompt />
						</StyledComponentsRegistry>
					</IdleTimerWrapper>
				</AcademicProvider>
			</body>
		</html>
	);
}
