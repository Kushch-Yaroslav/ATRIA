// Modified for Atria: compatibility with the existing MCP loading surface.
import { AtriaMark } from './AtriaMark';
export default function LoadingMark({
  className = '',
}: {
  className?: string;
  cycleInterval?: number;
}) {
  return <AtriaMark className={'size-8 ' + className} phase="streaming" />;
}
