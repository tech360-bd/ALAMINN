import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { eventConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(eventConfig);
export const POST = makeCreateHandler(eventConfig);
