import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { eventConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(eventConfig);
export const PUT = makeUpdateHandler(eventConfig);
export const DELETE = makeDeleteHandler(eventConfig);
