'use client';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Play, Calculator, Coffee, ArrowRight } from 'lucide-react';

interface FlowtimeDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const steps = [
  {
    icon: Play,
    title: 'Work until you naturally stop',
    description: 'Start the timer and focus on your task. No rigid 25-minute blocks—work for as long as your flow state lasts.',
  },
  {
    icon: Calculator,
    title: 'Calculate your break',
    description: 'When you lose focus, end the session. Your break time is automatically calculated: work time ÷ 5.',
  },
  {
    icon: Coffee,
    title: 'Rest proportionally',
    description: 'Take your earned break. Longer focus sessions earn longer breaks. Then start fresh when ready.',
  },
];

export function FlowtimeDrawer({ open, onOpenChange }: FlowtimeDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="bg-background-elevated border-l border-foreground/[0.06] w-full sm:max-w-md overflow-y-auto">
        <SheetHeader className="text-left">
          <SheetTitle className="text-2xl font-semibold text-foreground">
            What is Flowtime?
          </SheetTitle>
          <SheetDescription className="text-foreground-muted text-base">
            A flexible alternative to Pomodoro that adapts to your natural focus patterns.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-8 space-y-6">
          {steps.map((step, index) => (
            <div key={index} className="flex gap-4">
              {/* Step number & icon */}
              <div className="flex-shrink-0">
                <div className="w-10 h-10 rounded-xl bg-surface flex items-center justify-center border border-foreground/[0.06]">
                  <step.icon className="w-5 h-5 text-accent" />
                </div>
              </div>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-foreground mb-1">
                  {step.title}
                </h3>
                <p className="text-sm text-foreground-muted leading-relaxed">
                  {step.description}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Key difference callout */}
        <div className="mt-8 p-4 rounded-2xl bg-surface border border-foreground/[0.06]">
          <h4 className="text-sm font-semibold text-foreground mb-2">
            Why not Pomodoro?
          </h4>
          <p className="text-sm text-foreground-muted leading-relaxed">
            Pomodoro interrupts you every 25 minutes, breaking flow states. Flowtime respects your natural rhythm—work longer when you&apos;re in the zone, take proportional breaks when you need them.
          </p>
        </div>

        {/* CTA */}
        <div className="mt-8">
          <Button
            onClick={() => onOpenChange(false)}
            className="w-full"
            size="lg"
          >
            Got it, let&apos;s start
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
