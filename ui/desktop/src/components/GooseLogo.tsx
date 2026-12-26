// Modified for Atria: static brand mark.
import { AtriaMark } from './AtriaMark';
export default function GooseLogo({
  className = '',
  size = 'default',
}: {
  className?: string;
  size?: 'small' | 'default';
  hover?: boolean;
}) {
  return <AtriaMark className={className + (size === 'small' ? ' size-8' : ' size-16')} />;
}
