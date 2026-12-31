// Modified for AURVETRA: compatibility with the existing MCP loading surface.
import { AURVETRAMark } from './AURVETRAMark';
export default function LoadingMark({
  className = '',
}: {
  className?: string;
  cycleInterval?: number;
}) {
  return <AURVETRAMark className={'size-8 ' + className} phase="streaming" />;
}
