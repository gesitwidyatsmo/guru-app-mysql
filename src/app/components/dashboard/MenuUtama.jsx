import Link from 'next/link';

export default function MenuUtama({ filteredMenuItems }) {
	const iconBgMap = {
		'neo-card-orange': 'bg-[#E07A5F] text-[#18181B]',
		'neo-card-yellow': 'bg-[#F2CC8F] text-[#18181B]',
		'neo-card-teal': 'bg-[#52B788] text-[#18181B]',
		'neo-card-blue': 'bg-[#6C91BF] text-[#18181B]',
		'neo-card-peach': 'bg-[#EDEAE2] text-[#18181B]',
	};

	return (
		<div className='mb-8'>
			<h2 className='text-xl sm:text-2xl font-black text-[#18181B] mb-4 flex items-center gap-2'>
				<span className='text-2xl'>📚</span>
				Menu Utama
			</h2>
			<div className='grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-5'>
				{filteredMenuItems.map((item, idx) => (
					<Link
						key={idx}
						href={item.route}
						className='neo-card cursor-pointer group flex flex-col items-center justify-center text-center gap-3 hover:bg-[#F6F4EF]'>
						<div className={`${iconBgMap[item.color] || 'bg-[#EDEAE2] text-[#18181B]'} border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] rounded-xl p-3 sm:p-3.5 transition-transform group-hover:scale-105 group-hover:-rotate-2`}>
							<div className='[&>svg]:w-6 [&>svg]:h-6 sm:[&>svg]:w-7 sm:[&>svg]:h-7'>{item.icon}</div>
						</div>

						<p className='font-extrabold text-sm sm:text-base text-[#18181B]'>
							{item.label}
						</p>
					</Link>
				))}
			</div>
		</div>
	);
}
