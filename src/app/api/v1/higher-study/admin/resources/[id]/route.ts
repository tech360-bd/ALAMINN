import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { resourceConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(resourceConfig);
export const PUT = makeUpdateHandler(resourceConfig);
export const DELETE = makeDeleteHandler(resourceConfig);
