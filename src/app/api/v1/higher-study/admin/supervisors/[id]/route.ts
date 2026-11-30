import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { supervisorConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(supervisorConfig);
export const PUT = makeUpdateHandler(supervisorConfig);
export const DELETE = makeDeleteHandler(supervisorConfig);
