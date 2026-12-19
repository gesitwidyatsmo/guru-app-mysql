import { getSchoolBranding } from '@/lib/schoolBranding';
import LoginClient from './LoginClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function LoginPage() {
	const initialBranding = await getSchoolBranding();
	return <LoginClient initialBranding={initialBranding} />;
}
