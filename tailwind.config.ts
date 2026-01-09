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
  				DEFAULT: 'rgba(255, 255, 255, 0.05)',
  				hover: 'rgba(255, 255, 255, 0.08)'
  			},
  			foreground: {
  				DEFAULT: 'hsl(var(--foreground))',
  				muted: 'hsl(var(--foreground-muted))',
  				subtle: 'hsl(var(--foreground-subtle))',
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				bright: '#6872D9',
  				glow: 'rgba(94, 106, 210, 0.3)',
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
  			sans: [
  				'var(--font-inter)',
  				'system-ui',
  				'sans-serif'
  			],
  			mono: [
  				'ui-monospace',
  				'SFMono-Regular',
  				'monospace'
  			]
  		},
  		letterSpacing: {
  			tighter: '-0.03em'
  		},
  		boxShadow: {
  			'card': '0 0 0 1px rgba(255,255,255,0.06), 0 2px 20px rgba(0,0,0,0.4), 0 0 40px rgba(0,0,0,0.2)',
  			'card-hover': '0 0 0 1px rgba(255,255,255,0.1), 0 8px 40px rgba(0,0,0,0.5), 0 0 80px rgba(94,106,210,0.1)',
  			'accent-glow': '0 0 0 1px rgba(94,106,210,0.5), 0 4px 12px rgba(94,106,210,0.3), inset 0 1px 0 0 rgba(255,255,255,0.2)',
  			'inner-highlight': 'inset 0 1px 0 0 rgba(255,255,255,0.1)',
  			'button-secondary': 'inset 0 1px 0 0 rgba(255,255,255,0.06)'
  		},
  		borderRadius: {
  			lg: 'var(--radius)',
  			xl: '12px',
  			'2xl': '16px',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)'
  		},
  		animation: {
  			'float-slow': 'float 10s ease-in-out infinite',
  			'float-medium': 'float 8s ease-in-out infinite',
  			'pulse-glow': 'pulse-glow 4s ease-in-out infinite',
  			'celebrate-pulse': 'celebrate-pulse 1.5s ease-out forwards'
  		},
  		keyframes: {
  			float: {
  				'0%, 100%': {
  					transform: 'translateY(0) rotate(0deg)'
  				},
  				'50%': {
  					transform: 'translateY(-20px) rotate(1deg)'
  				}
  			},
  			'pulse-glow': {
  				'0%, 100%': {
  					opacity: '0.1'
  				},
  				'50%': {
  					opacity: '0.15'
  				}
  			},
  			'celebrate-pulse': {
  				'0%': {
  					boxShadow: '0 0 0 0 rgba(94, 106, 210, 0.5)',
  					opacity: '1'
  				},
  				'50%': {
  					boxShadow: '0 0 40px 20px rgba(94, 106, 210, 0.3)',
  					opacity: '1'
  				},
  				'100%': {
  					boxShadow: '0 0 0 0 rgba(94, 106, 210, 0)',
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
