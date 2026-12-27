// Modified for AURVETRA: desktop identity and local-first experience.
import { AURVETRAMark } from './AURVETRAMark';
import { ChatState } from '../types/chatState';
import { defineMessages, useIntl } from '../i18n';

interface LoadingGooseProps {
  message?: string;
  chatState?: ChatState;
}

const i18n = defineMessages({
  loadingConversation: {
    id: 'loadingGoose.loadingConversation',
    defaultMessage: 'loading conversation...',
  },
  thinking: {
    id: 'loadingGoose.thinking',
    defaultMessage: 'AURVETRA is thinking…',
  },
  streaming: {
    id: 'loadingGoose.streaming',
    defaultMessage: 'AURVETRA is working on it…',
  },
  waiting: {
    id: 'loadingGoose.waiting',
    defaultMessage: 'AURVETRA is waiting…',
  },
  compacting: {
    id: 'loadingGoose.compacting',
    defaultMessage: 'AURVETRA is compacting the conversation...',
  },
  idle: {
    id: 'loadingGoose.idle',
    defaultMessage: 'AURVETRA is working on it…',
  },
  restartingAgent: {
    id: 'loadingGoose.restartingAgent',
    defaultMessage: 'restarting session...',
  },
});

const STATE_MESSAGE_KEYS: Record<ChatState, keyof typeof i18n> = {
  [ChatState.LoadingConversation]: 'loadingConversation',
  [ChatState.Thinking]: 'thinking',
  [ChatState.Streaming]: 'streaming',
  [ChatState.WaitingForUserInput]: 'waiting',
  [ChatState.Compacting]: 'compacting',
  [ChatState.Idle]: 'idle',
  [ChatState.RestartingAgent]: 'restartingAgent',
};

const LoadingGoose = ({ message, chatState = ChatState.Idle }: LoadingGooseProps) => {
  const intl = useIntl();
  const displayMessage = message || intl.formatMessage(i18n[STATE_MESSAGE_KEYS[chatState]]);
  const phase =
    chatState === ChatState.WaitingForUserInput
      ? 'waiting'
      : chatState === ChatState.Idle
        ? 'completed'
        : chatState === ChatState.Streaming
          ? 'streaming'
          : chatState === ChatState.Compacting
            ? 'retrieval'
            : 'thinking';
  const icon = <AURVETRAMark phase={phase} className="size-10 shrink-0" />;

  return (
    <div className="w-full animate-fade-slide-up">
      <div
        data-testid="loading-indicator"
        className="flex items-center gap-2 text-xs text-text-primary py-2"
      >
        {icon}
        {displayMessage}
      </div>
    </div>
  );
};

export default LoadingGoose;
