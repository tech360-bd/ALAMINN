import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { cityConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(cityConfig);
export const PUT = makeUpdateHandler(cityConfig);
export const DELETE = makeDeleteHandler(cityConfig);
