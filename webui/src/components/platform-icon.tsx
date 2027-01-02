import { PlugIcon } from "lucide-react";
import dingtalkIcon from "@/assets/icons/platforms/dingtalk.svg";
import discordIcon from "@/assets/icons/platforms/discord.svg";
import feishuIcon from "@/assets/icons/platforms/feishu.png";
import googlechatIcon from "@/assets/icons/platforms/googlechat.svg";
import kookIcon from "@/assets/icons/platforms/kook.png";
import matrixIcon from "@/assets/icons/platforms/matrix.svg";
import mattermostIcon from "@/assets/icons/platforms/mattermost.svg";
import qqIcon from "@/assets/icons/platforms/qq.svg";
import rocketchatIcon from "@/assets/icons/platforms/rocketchat.svg";
import signalIcon from "@/assets/icons/platforms/signal.svg";
import slackIcon from "@/assets/icons/platforms/slack.svg";
import teamsIcon from "@/assets/icons/platforms/teams.svg";
import telegramIcon from "@/assets/icons/platforms/telegram.svg";
import vocechatIcon from "@/assets/icons/platforms/vocechat.png";
import webhookIcon from "@/assets/icons/platforms/webhook.svg";
import whatsappIcon from "@/assets/icons/platforms/whatsapp.svg";
import yunhuIcon from "@/assets/icons/platforms/yunhu.png";
import { cn } from "@/lib/utils";

const PLATFORM_ICONS: Record<string, string> = {
  qq: qqIcon,
  discord: discordIcon,
  telegram: telegramIcon,
  feishu: feishuIcon,
  dingtalk: dingtalkIcon,
  yunhu: yunhuIcon,
  kook: kookIcon,
  vocechat: vocechatIcon,
  matrix: matrixIcon,
  signal: signalIcon,
  teams: teamsIcon,
  googlechat: googlechatIcon,
  slack: slackIcon,
  mattermost: mattermostIcon,
  rocketchat: rocketchatIcon,
  whatsapp: whatsappIcon,
  webhook: webhookIcon,
};

const DARK_INK_PLATFORMS = new Set(["matrix"]);

export function getPlatformIconSrc(platform: string): string | null {
  if (!platform) return null;
  return PLATFORM_ICONS[platform.toLowerCase()] ?? null;
}

export function isDarkInkPlatform(platform: string): boolean {
  return DARK_INK_PLATFORMS.has(platform.toLowerCase());
}

export function PlatformIcon({
  platform,
  className,
}: {
  platform: string;
  className?: string;
}) {
  const src = getPlatformIconSrc(platform);
  if (!src) {
    return (
      <PlugIcon
        aria-hidden="true"
        className={cn("size-4 shrink-0 text-muted-foreground", className)}
      />
    );
  }
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      className={cn(
        "size-4 shrink-0 rounded-[3px] object-contain",
        isDarkInkPlatform(platform) && "dark:invert",
        className,
      )}
    />
  );
}
