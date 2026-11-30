import { AppModule, AppNotification } from "../types";

export function createNotification(params: {
  title: string;
  message: string;
  type: AppNotification["type"];
  module: AppModule;
}): AppNotification {
  return {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: params.title,
    message: params.message,
    type: params.type,
    module: params.module,
    timestamp: new Date().toISOString(),
    read: false,
  };
}
