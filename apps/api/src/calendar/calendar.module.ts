import { FinanceModule } from "../finance/finance.module";
import { Module } from "@nestjs/common";
import { CalendarController } from "./calendar.controller";
import { CalendarService } from "./calendar.service";

@Module({
  imports: [FinanceModule],
  controllers: [CalendarController],
  providers: [CalendarService]
})
export class CalendarModule {}
