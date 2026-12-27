import { monitor } from "@ds/integrations/monitoring";

/** One log for the whole worker. */
export const log = monitor("worker");
