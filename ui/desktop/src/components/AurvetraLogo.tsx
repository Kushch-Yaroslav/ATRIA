// Modified for AURVETRA: static brand mark.
import { AURVETRAMark } from './AURVETRAMark';
export default function AurvetraLogo({
  className = '',
  size = 'default',
}: {
  className?: string;
  size?: 'small' | 'default';
  hover?: boolean;
}) {
  return <AURVETRAMark className={className + (size === 'small' ? ' size-8' : ' size-16')} />;
}
