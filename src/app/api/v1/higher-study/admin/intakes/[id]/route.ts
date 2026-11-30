import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { intakeConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(intakeConfig);
export const PUT = makeUpdateHandler(intakeConfig);
export const DELETE = makeDeleteHandler(intakeConfig);
