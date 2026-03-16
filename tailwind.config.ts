import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
  	extend: {
  		colors: {
  			background: {
  				DEFAULT: 'hsl(var(--background))',
  				base: 'hsl(var(--background))',
  				deep: 'hsl(var(--background-deep))',
  				elevated: 'hsl(var(--background-elevated))',
  			},
  			surface: {
  				DEFAULT: 'rgba(240, 228, 208, 0.05)',
  				hover: 'rgba(240, 228, 208, 0.08)'
  			},
  			foreground: {
  				DEFAULT: 'hsl(var(--foreground))',
  				muted: 'hsl(var(--foreground-muted))',
  				subtle: 'hsl(var(--foreground-subtle))',
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				bright: '#D9956A',
  				glow: 'rgba(196, 131, 90, 0.25)',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			border: 'hsl(var(--border))',
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			chart: {
  				'1': 'hsl(var(--chart-1))',
  				'2': 'hsl(var(--chart-2))',
  				'3': 'hsl(var(--chart-3))',
  				'4': 'hsl(var(--chart-4))',
  				'5': 'hsl(var(--chart-5))'
  			}
  		},
  		fontFamily: {
  			sans: ['var(--font-dm-sans)', 'system-ui', 'sans-serif'],
  			display: ['var(--font-instrument-serif)', 'Georgia', 'serif'],
  			mono: ['ui-monospace', 'SFMono-Regular', 'monospace']
  		},
  		letterSpacing: {
  			tighter: '-0.03em'
  		},
  		boxShadow: {
  			'card': '0 0 0 1px rgba(240,228,208,0.06), 0 2px 20px rgba(0,0,0,0.4), 0 0 40px rgba(0,0,0,0.2)',
  			'card-hover': '0 0 0 1px rgba(240,228,208,0.08), 0 8px 40px rgba(0,0,0,0.5), 0 0 80px rgba(196,131,90,0.08)',
  			'accent-glow': '0 0 0 1px rgba(196,131,90,0.5), 0 4px 12px rgba(196,131,90,0.25), inset 0 1px 0 0 rgba(240,228,208,0.15)',
  			'inner-highlight': 'inset 0 1px 0 0 rgba(240,228,208,0.1)',
  			'button-secondary': 'inset 0 1px 0 0 rgba(240,228,208,0.06)'
  		},
  		borderRadius: {
  			lg: 'var(--radius)',
  			xl: '12px',
  			'2xl': '16px',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)'
  		},
  		animation: {
  			'celebrate-pulse': 'celebrate-pulse 1.5s ease-out forwards'
  		},
  		keyframes: {
  			'celebrate-pulse': {
  				'0%': {
  					boxShadow: '0 0 0 0 rgba(196, 131, 90, 0.5)',
  					opacity: '1'
  				},
  				'50%': {
  					boxShadow: '0 0 40px 20px rgba(196, 131, 90, 0.3)',
  					opacity: '1'
  				},
  				'100%': {
  					boxShadow: '0 0 0 0 rgba(196, 131, 90, 0)',
  					opacity: '0'
  				}
  			}
  		},
  		transitionTimingFunction: {
  			'expo-out': 'cubic-bezier(0.16, 1, 0.3, 1)'
  		}
  	}
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
