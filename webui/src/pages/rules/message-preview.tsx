import { Message, MessageContent, MessageHeader } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";

export function MessagePreview({
  header,
  title,
  content,
  text,
}: {
  header?: string;
  title?: string;
  content?: string;
  text: string;
}) {
  return (
    <Message>
      <MessageContent>
        {header && <MessageHeader>{header}</MessageHeader>}
        <Bubble variant="muted">
          <BubbleContent className="[overflow-wrap:anywhere]">
            {(title || content) && (
              <div className="mb-1.5 border-l-2 border-primary pl-2">
                {title && <p className="font-medium">{title}</p>}
                {content && <p className="text-xs text-muted-foreground">{content}</p>}
              </div>
            )}
            <p className="whitespace-pre-wrap">{text}</p>
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}
