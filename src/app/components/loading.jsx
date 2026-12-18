import React from 'react';

const PAGE_PATH =
	'M90,0 L90,120 L11,120 C4.92486775,120 0,115.075132 0,109 L0,11 C0,4.92486775 4.92486775,0 11,0 L90,0 Z M71.5,81 L18.5,81 C17.1192881,81 16,82.1192881 16,83.5 C16,84.8254834 17.0315359,85.9100387 18.3356243,85.9946823 L18.5,86 L71.5,86 C72.8807119,86 74,84.8807119 74,83.5 C74,82.1745166 72.9684641,81.0899613 71.6643757,81.0053177 L71.5,81 Z M71.5,57 L18.5,57 C17.1192881,57 16,58.1192881 16,59.5 C16,60.8254834 17.0315359,61.9100387 18.3356243,61.9946823 L18.5,62 L71.5,62 C72.8807119,62 74,60.8807119 74,59.5 C74,58.1745166 72.9684641,57 71.5,57 Z M71.5,33 L18.5,33 C17.1192881,33 16,34.1192881 16,35.5 C16,36.8254834 17.0315359,37.9100387 18.3356243,37.9946823 L18.5,38 L71.5,38 C72.8807119,38 74,36.8807119 74,35.5 C74,34.1192881 72.9684641,33 71.5,33 Z';

const Loader = ({ text = 'Memuat Data...' }) => {
	return (
		<div
			role='status'
			aria-live='polite'
			className='min-h-[100dvh] bg-[var(--background)] flex flex-col items-center justify-center p-4'>
			<div
				aria-hidden='true'
				className='neo-book-loader'>
				<div className='neo-book-cover'>
					<ul>
						{[0, 1, 2, 3, 4, 5].map((idx) => (
							<li key={idx}>
								<svg
									fill='currentColor'
									stroke='var(--neo-black)'
									strokeWidth='2.5'
									strokeLinejoin='round'
									viewBox='0 0 90 120'>
									<path d={PAGE_PATH} />
								</svg>
							</li>
						))}
					</ul>
				</div>
			</div>

			<div className='mt-6 inline-flex items-center gap-2 px-4 py-1.5 bg-white border-2 border-[var(--neo-black)] rounded-xl shadow-[3px_3px_0px_0px_var(--neo-black)]'>
				<span
					aria-hidden='true'
					className='w-2.5 h-2.5 rounded-full bg-[var(--neo-orange)] border border-[var(--neo-black)] animate-pulse'
				/>
				<span className='text-xs sm:text-sm font-black uppercase tracking-wider text-[var(--neo-black)]'>
					{text}
				</span>
			</div>
		</div>
	);
};

export default Loader;
