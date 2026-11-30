import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { intakeConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(intakeConfig);
export const POST = makeCreateHandler(intakeConfig);
