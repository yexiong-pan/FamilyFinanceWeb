-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('OWNER');

-- CreateEnum
CREATE TYPE "TransactionKind" AS ENUM ('expense', 'income', 'transfer', 'adjustment');

-- CreateEnum
CREATE TYPE "TransactionSource" AS ENUM ('manual', 'alipay', 'wechat');

-- CreateEnum
CREATE TYPE "InvestmentHoldingType" AS ENUM ('fund', 'stock', 'etf');

-- CreateEnum
CREATE TYPE "LiabilityType" AS ENUM ('mortgage', 'carLoan', 'consumerInstallment', 'creditCard', 'privateLoan', 'other');

-- CreateEnum
CREATE TYPE "LiabilityStatus" AS ENUM ('active', 'paidOff', 'closed');

-- CreateEnum
CREATE TYPE "LiabilityRepaymentSchedule" AS ENUM ('monthly', 'flexible');

-- CreateEnum
CREATE TYPE "MortgageLoanPartKind" AS ENUM ('commercial', 'providentFund');

-- CreateEnum
CREATE TYPE "MortgageRateType" AS ENUM ('fixed', 'lprFloating', 'providentFundPolicy');

-- CreateEnum
CREATE TYPE "MortgageRepaymentMethod" AS ENUM ('equalPrincipalAndInterest', 'equalPrincipal');

-- CreateEnum
CREATE TYPE "MortgageRateSource" AS ENUM ('contract', 'lprRepricing', 'shanghaiProvidentFundPolicy', 'bankNotice', 'manualCorrection');

-- CreateEnum
CREATE TYPE "MortgageRepaymentSource" AS ENUM ('bankStatement', 'manual');

-- CreateEnum
CREATE TYPE "ProvidentFundContributionSource" AS ENUM ('annualAdjustment', 'employmentChange', 'manualCorrection');

-- CreateEnum
CREATE TYPE "MortgageProvidentFundRole" AS ENUM ('borrower', 'spouse', 'parentChild');

-- CreateEnum
CREATE TYPE "MortgageMonthlyRepaymentStatus" AS ENUM ('confirmed');

-- CreateEnum
CREATE TYPE "ProvidentFundAccountTransactionType" AS ENUM ('monthlyContribution', 'monthlyOffset');

-- CreateEnum
CREATE TYPE "ExpenseNature" AS ENUM ('fixed', 'necessary', 'flexible', 'goal');

-- CreateEnum
CREATE TYPE "AssetPurpose" AS ENUM ('daily', 'emergency', 'goal', 'investment', 'restricted');

-- CreateEnum
CREATE TYPE "ExerciseIntensity" AS ENUM ('low', 'moderate', 'high');

-- CreateEnum
CREATE TYPE "StrengthMovementMetric" AS ENUM ('reps', 'seconds');

-- CreateEnum
CREATE TYPE "BodyMeasurementContext" AS ENUM ('morningFasting', 'other');

-- CreateEnum
CREATE TYPE "GlucoseContext" AS ENUM ('fasting', 'beforeMeal', 'afterMeal1h', 'afterMeal2h', 'bedtime', 'random');

-- CreateEnum
CREATE TYPE "MealType" AS ENUM ('breakfast', 'lunch', 'dinner', 'snack');

-- CreateEnum
CREATE TYPE "ExerciseRelation" AS ENUM ('before', 'after');

-- CreateEnum
CREATE TYPE "GlucoseSource" AS ENUM ('manual', 'meter', 'cgm');

-- CreateEnum
CREATE TYPE "MedicationPlanStatus" AS ENUM ('active', 'paused', 'stopped');

-- CreateEnum
CREATE TYPE "MedicationDoseStatus" AS ENUM ('taken', 'missed', 'paused');

-- CreateEnum
CREATE TYPE "MedicationAdministrationRoute" AS ENUM ('oral', 'injection', 'topical', 'other');

-- CreateEnum
CREATE TYPE "MedicationFrequency" AS ENUM ('daily', 'weekly', 'interval');

-- CreateEnum
CREATE TYPE "MedicationInventoryEventType" AS ENUM ('initial', 'restock', 'adjustment', 'consumption');

-- CreateEnum
CREATE TYPE "HealthFollowupStatus" AS ENUM ('scheduled', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "CalendarEventType" AS ENUM ('schedule', 'anniversary');

-- CreateEnum
CREATE TYPE "CalendarSystem" AS ENUM ('solar', 'lunar');

-- CreateEnum
CREATE TYPE "CalendarRecurrence" AS ENUM ('none', 'daily', 'weekly', 'monthly', 'yearly');

-- CreateEnum
CREATE TYPE "CalendarEventStatus" AS ENUM ('scheduled', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "MonthlyActionStatus" AS ENUM ('pending', 'completed', 'cancelled');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "avatarData" TEXT,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "role" "UserRole" NOT NULL DEFAULT 'OWNER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthInvitation" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthRateLimit" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL,
    "blockedUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthRateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSecurityEvent" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "subjectHash" TEXT,
    "sourceIpHash" TEXT,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSecurityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Family" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legacyInvestmentsMergedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Family_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyMember" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "icon" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'OWNER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FamilyMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "purpose" "AssetPurpose",
    "ownerName" TEXT NOT NULL,
    "currentValue" DECIMAL(18,2) NOT NULL,
    "cumulativeProfit" DECIMAL(18,2),
    "cashBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "deletedAt" TIMESTAMP(3),
    "legacyPortfolioId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountMonthlyProfit" (
    "accountId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "AccountMonthlyProfit_pkey" PRIMARY KEY ("accountId","month")
);

-- CreateTable
CREATE TABLE "AccountTypeOption" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountTypeOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "TransactionKind" NOT NULL,
    "note" TEXT,
    "expenseNature" "ExpenseNature",
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceTransaction" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "accountId" TEXT,
    "categoryId" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "kind" "TransactionKind" NOT NULL,
    "categoryName" TEXT NOT NULL,
    "memberName" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "note" TEXT,
    "source" "TransactionSource",
    "sourceCategory" TEXT,
    "sourceRecordKey" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoryMapping" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "source" "TransactionSource" NOT NULL,
    "kind" "TransactionKind" NOT NULL,
    "sourceCategory" TEXT NOT NULL,
    "targetCategoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoryMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Budget" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "categoryId" TEXT,
    "month" TEXT NOT NULL,
    "categoryName" TEXT NOT NULL,
    "limitAmount" DECIMAL(18,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestmentHolding" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "InvestmentHoldingType" NOT NULL,
    "marketValue" DECIMAL(18,2) NOT NULL,
    "investedAmount" DECIMAL(18,2),
    "profit" DECIMAL(18,2) NOT NULL,
    "note" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestmentHolding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Liability" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LiabilityType" NOT NULL,
    "ownerName" TEXT NOT NULL,
    "initialBalance" DECIMAL(18,2),
    "currentBalance" DECIMAL(18,2) NOT NULL,
    "monthlyPayment" DECIMAL(18,2),
    "paymentDay" INTEGER,
    "repaymentSchedule" "LiabilityRepaymentSchedule" NOT NULL DEFAULT 'monthly',
    "remainingPeriods" INTEGER,
    "lender" TEXT,
    "status" "LiabilityStatus" NOT NULL DEFAULT 'active',
    "note" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Liability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mortgage" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "liabilityId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lender" TEXT,
    "repaymentDay" INTEGER NOT NULL,
    "note" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Mortgage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MortgageLoanPart" (
    "id" TEXT NOT NULL,
    "mortgageId" TEXT NOT NULL,
    "kind" "MortgageLoanPartKind" NOT NULL,
    "name" TEXT NOT NULL,
    "initialPrincipal" DECIMAL(18,2) NOT NULL,
    "outstandingPrincipal" DECIMAL(18,2) NOT NULL,
    "rateType" "MortgageRateType" NOT NULL,
    "occupancyType" TEXT,
    "lprSpread" DECIMAL(8,4),
    "repricingCycleMonths" INTEGER,
    "repricingDate" TIMESTAMP(3),
    "repaymentMethod" "MortgageRepaymentMethod" NOT NULL,
    "firstRepaymentDate" TIMESTAMP(3) NOT NULL,
    "totalPeriods" INTEGER NOT NULL,
    "remainingPeriods" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MortgageLoanPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MortgageLoanRateVersion" (
    "id" TEXT NOT NULL,
    "loanPartId" TEXT NOT NULL,
    "annualRate" DECIMAL(8,4) NOT NULL,
    "effectiveDate" TIMESTAMP(3) NOT NULL,
    "source" "MortgageRateSource" NOT NULL,
    "lprValue" DECIMAL(8,4),
    "lprPublishedMonth" TEXT,
    "policyVersion" TEXT,
    "evidenceNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MortgageLoanRateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MortgageLoanPartRepayment" (
    "id" TEXT NOT NULL,
    "loanPartId" TEXT NOT NULL,
    "monthlyRepaymentId" TEXT,
    "sequence" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "principal" DECIMAL(18,2) NOT NULL,
    "interest" DECIMAL(18,2) NOT NULL,
    "source" "MortgageRepaymentSource" NOT NULL DEFAULT 'bankStatement',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MortgageLoanPartRepayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MortgageMonthlyRepayment" (
    "id" TEXT NOT NULL,
    "mortgageId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" "MortgageMonthlyRepaymentStatus" NOT NULL DEFAULT 'confirmed',
    "totalAmount" DECIMAL(18,2) NOT NULL,
    "providentFundOffset" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "selfFundAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MortgageMonthlyRepayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProvidentFundAccount" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "basicBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "supplementaryBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "basicMonthlyContribution" DECIMAL(18,2),
    "supplementaryMonthlyContribution" DECIMAL(18,2),
    "monthlyContributionDay" INTEGER NOT NULL DEFAULT 11,
    "balanceUpdatedOn" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProvidentFundAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MortgageProvidentFundParticipant" (
    "id" TEXT NOT NULL,
    "mortgageId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "role" "MortgageProvidentFundRole" NOT NULL,
    "priority" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MortgageProvidentFundParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProvidentFundContributionRate" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "effectiveMonth" TEXT NOT NULL,
    "basicMonthlyContribution" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "supplementaryMonthlyContribution" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "source" "ProvidentFundContributionSource" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProvidentFundContributionRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProvidentFundAccountTransaction" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "mortgageMonthlyRepaymentId" TEXT,
    "month" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "type" "ProvidentFundAccountTransactionType" NOT NULL,
    "basicAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "supplementaryAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProvidentFundAccountTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiabilityRepayment" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "liabilityId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "note" TEXT,
    "appliedToLive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiabilityRepayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiabilitySnapshot" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "liabilityId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "currentBalance" DECIMAL(18,2) NOT NULL,
    "monthlyPayment" DECIMAL(18,2),
    "paymentDay" INTEGER,
    "repaymentSchedule" "LiabilityRepaymentSchedule" NOT NULL DEFAULT 'monthly',
    "status" "LiabilityStatus" NOT NULL DEFAULT 'active',
    "remainingPeriods" INTEGER,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiabilitySnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestmentSnapshot" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "holdingId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "investedAmount" DECIMAL(18,2) NOT NULL,
    "marketValue" DECIMAL(18,2) NOT NULL,
    "contributionAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "redemptionAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "redemptionCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "realizedProfit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestmentSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthlyReview" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "incomeConfirmedAt" TIMESTAMP(3),
    "spendingConfirmedAt" TIMESTAMP(3),
    "assetsConfirmedAt" TIMESTAMP(3),
    "liabilitiesConfirmedAt" TIMESTAMP(3),
    "investmentsConfirmedAt" TIMESTAMP(3),
    "reviewCompletedAt" TIMESTAMP(3),
    "summary" TEXT,
    "good" TEXT,
    "improve" TEXT,
    "nextFocus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonthlyReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringCashflow" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "TransactionKind" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "dayOfMonth" INTEGER NOT NULL,
    "memberName" TEXT,
    "accountId" TEXT,
    "categoryId" TEXT,
    "expenseNature" "ExpenseNature",
    "startMonth" TEXT,
    "endMonth" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringCashflow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialSafetySettings" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "emergencyReserve" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "plannedMonthlySavings" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "liquidAccountIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialSafetySettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthlyReviewAction" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "monthlyReviewId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ownerName" TEXT,
    "dueDate" TIMESTAMP(3),
    "targetAmount" DECIMAL(18,2),
    "status" "MonthlyActionStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonthlyReviewAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberHealthProfile" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "weightTrackingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "exerciseTrackingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "glucoseTrackingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "hba1cTrackingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "medicationTrackingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "targetWeightKg" DECIMAL(6,2),
    "targetDate" TIMESTAMP(3),
    "weeklyExerciseMinutesGoal" INTEGER NOT NULL DEFAULT 150,
    "weeklyStrengthSessionsGoal" INTEGER NOT NULL DEFAULT 2,
    "strengthExerciseGoals" JSONB,
    "dailyStepsGoal" INTEGER NOT NULL DEFAULT 8000,
    "glucoseIntervalDays" INTEGER NOT NULL DEFAULT 7,
    "glucoseLowThreshold" DECIMAL(5,2) NOT NULL DEFAULT 3.9,
    "glucoseTargets" JSONB,
    "hba1cTargetMax" DECIMAL(4,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberHealthProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BodyMeasurement" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "weightKg" DECIMAL(6,2) NOT NULL,
    "waistCm" DECIMAL(6,2),
    "context" "BodyMeasurementContext" NOT NULL DEFAULT 'other',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BodyMeasurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExerciseLog" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "type" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "intensity" "ExerciseIntensity" NOT NULL,
    "isStrengthTraining" BOOLEAN NOT NULL DEFAULT false,
    "steps" INTEGER,
    "estimatedCalories" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExerciseLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StrengthExerciseMovement" (
    "id" TEXT NOT NULL,
    "exerciseLogId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "metric" "StrengthMovementMetric" NOT NULL DEFAULT 'reps',
    "sets" INTEGER[],
    "variant" TEXT,
    "addedWeightKg" DECIMAL(6,2),
    "assistanceWeightKg" DECIMAL(6,2),
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StrengthExerciseMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BloodGlucoseRecord" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "glucoseMmol" DECIMAL(5,2) NOT NULL,
    "context" "GlucoseContext" NOT NULL,
    "meal" "MealType",
    "exerciseRelation" "ExerciseRelation",
    "medicationTaken" BOOLEAN,
    "symptoms" TEXT,
    "note" TEXT,
    "source" "GlucoseSource" NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BloodGlucoseRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Hba1cRecord" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "valuePercent" DECIMAL(4,2) NOT NULL,
    "facility" TEXT,
    "doctorAdvice" TEXT,
    "nextReviewDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Hba1cRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyHealthReview" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "weekStart" TIMESTAMP(3) NOT NULL,
    "good" TEXT,
    "obstacle" TEXT,
    "nextAction" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeeklyHealthReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationPlan" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "specification" TEXT,
    "administrationRoute" "MedicationAdministrationRoute" NOT NULL DEFAULT 'oral',
    "frequency" "MedicationFrequency" NOT NULL DEFAULT 'daily',
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "intervalDays" INTEGER,
    "doseUnit" TEXT,
    "stockUnit" TEXT NOT NULL,
    "doseQuantity" DECIMAL(8,2) NOT NULL,
    "inventoryPerDose" DECIMAL(8,2),
    "scheduleSlots" JSONB NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "purpose" TEXT,
    "instructions" TEXT,
    "status" "MedicationPlanStatus" NOT NULL DEFAULT 'active',
    "currentStock" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "lowStockDays" INTEGER NOT NULL DEFAULT 7,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationDoseRecord" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "scheduledDate" TIMESTAMP(3) NOT NULL,
    "slotId" TEXT NOT NULL,
    "scheduledLabel" TEXT NOT NULL,
    "status" "MedicationDoseStatus" NOT NULL,
    "quantityUsed" DECIMAL(8,2) NOT NULL,
    "actualDoseQuantity" DECIMAL(8,2),
    "injectionSite" TEXT,
    "takenAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationDoseRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationInventoryEvent" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "doseRecordId" TEXT,
    "type" "MedicationInventoryEventType" NOT NULL,
    "quantityDelta" DECIMAL(10,2) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MedicationInventoryEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthFollowup" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "hospital" TEXT,
    "department" TEXT,
    "doctor" TEXT,
    "type" TEXT NOT NULL,
    "tests" JSONB,
    "reminderDays" INTEGER NOT NULL DEFAULT 7,
    "status" "HealthFollowupStatus" NOT NULL DEFAULT 'scheduled',
    "resultSummary" TEXT,
    "doctorAdvice" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthFollowup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarEvent" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "CalendarEventType" NOT NULL,
    "calendarSystem" "CalendarSystem" NOT NULL DEFAULT 'solar',
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "startTime" TEXT,
    "endTime" TEXT,
    "allDay" BOOLEAN NOT NULL DEFAULT true,
    "recurrence" "CalendarRecurrence" NOT NULL DEFAULT 'none',
    "recurrenceEndDate" DATE,
    "lunarMonth" INTEGER,
    "lunarDay" INTEGER,
    "lunarLeapMonth" BOOLEAN NOT NULL DEFAULT false,
    "originalYear" INTEGER,
    "showCountdown" BOOLEAN NOT NULL DEFAULT false,
    "reminderDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "location" TEXT,
    "note" TEXT,
    "status" "CalendarEventStatus" NOT NULL DEFAULT 'scheduled',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarEventParticipant" (
    "eventId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,

    CONSTRAINT "CalendarEventParticipant_pkey" PRIMARY KEY ("eventId","memberId")
);

-- CreateTable
CREATE TABLE "AccountSnapshot" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "cashBalance" DECIMAL(18,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "successRows" INTEGER NOT NULL DEFAULT 0,
    "failedRows" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_tokenHash_key" ON "AuthSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AuthSession_userId_expiresAt_idx" ON "AuthSession"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuthInvitation_tokenHash_key" ON "AuthInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "AuthInvitation_familyId_memberId_idx" ON "AuthInvitation"("familyId", "memberId");

-- CreateIndex
CREATE INDEX "AuthRateLimit_expiresAt_idx" ON "AuthRateLimit"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuthRateLimit_scope_keyHash_key" ON "AuthRateLimit"("scope", "keyHash");

-- CreateIndex
CREATE INDEX "AuthSecurityEvent_action_createdAt_idx" ON "AuthSecurityEvent"("action", "createdAt");

-- CreateIndex
CREATE INDEX "AuthSecurityEvent_subjectHash_createdAt_idx" ON "AuthSecurityEvent"("subjectHash", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyMember_familyId_name_key" ON "FamilyMember"("familyId", "name");

-- CreateIndex
CREATE INDEX "AccountMonthlyProfit_month_idx" ON "AccountMonthlyProfit"("month");

-- CreateIndex
CREATE UNIQUE INDEX "AccountTypeOption_familyId_name_key" ON "AccountTypeOption"("familyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Category_familyId_name_kind_key" ON "Category"("familyId", "name", "kind");

-- CreateIndex
CREATE INDEX "FinanceTransaction_familyId_sourceRecordKey_idx" ON "FinanceTransaction"("familyId", "sourceRecordKey");

-- CreateIndex
CREATE UNIQUE INDEX "CategoryMapping_familyId_source_kind_sourceCategory_key" ON "CategoryMapping"("familyId", "source", "kind", "sourceCategory");

-- CreateIndex
CREATE UNIQUE INDEX "Budget_familyId_month_categoryName_key" ON "Budget"("familyId", "month", "categoryName");

-- CreateIndex
CREATE UNIQUE INDEX "Mortgage_liabilityId_key" ON "Mortgage"("liabilityId");

-- CreateIndex
CREATE INDEX "Mortgage_familyId_deletedAt_idx" ON "Mortgage"("familyId", "deletedAt");

-- CreateIndex
CREATE INDEX "MortgageLoanPart_mortgageId_idx" ON "MortgageLoanPart"("mortgageId");

-- CreateIndex
CREATE INDEX "MortgageLoanRateVersion_loanPartId_effectiveDate_idx" ON "MortgageLoanRateVersion"("loanPartId", "effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "MortgageLoanRateVersion_loanPartId_effectiveDate_key" ON "MortgageLoanRateVersion"("loanPartId", "effectiveDate");

-- CreateIndex
CREATE INDEX "MortgageLoanPartRepayment_loanPartId_dueDate_idx" ON "MortgageLoanPartRepayment"("loanPartId", "dueDate");

-- CreateIndex
CREATE INDEX "MortgageLoanPartRepayment_monthlyRepaymentId_idx" ON "MortgageLoanPartRepayment"("monthlyRepaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "MortgageLoanPartRepayment_loanPartId_sequence_key" ON "MortgageLoanPartRepayment"("loanPartId", "sequence");

-- CreateIndex
CREATE INDEX "MortgageMonthlyRepayment_mortgageId_dueDate_idx" ON "MortgageMonthlyRepayment"("mortgageId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "MortgageMonthlyRepayment_mortgageId_month_key" ON "MortgageMonthlyRepayment"("mortgageId", "month");

-- CreateIndex
CREATE INDEX "ProvidentFundAccount_familyId_isActive_idx" ON "ProvidentFundAccount"("familyId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ProvidentFundAccount_familyId_memberId_key" ON "ProvidentFundAccount"("familyId", "memberId");

-- CreateIndex
CREATE INDEX "MortgageProvidentFundParticipant_accountId_idx" ON "MortgageProvidentFundParticipant"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "MortgageProvidentFundParticipant_mortgageId_accountId_key" ON "MortgageProvidentFundParticipant"("mortgageId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "MortgageProvidentFundParticipant_mortgageId_priority_key" ON "MortgageProvidentFundParticipant"("mortgageId", "priority");

-- CreateIndex
CREATE INDEX "ProvidentFundContributionRate_accountId_effectiveMonth_idx" ON "ProvidentFundContributionRate"("accountId", "effectiveMonth");

-- CreateIndex
CREATE UNIQUE INDEX "ProvidentFundContributionRate_accountId_effectiveMonth_key" ON "ProvidentFundContributionRate"("accountId", "effectiveMonth");

-- CreateIndex
CREATE INDEX "ProvidentFundAccountTransaction_accountId_month_type_idx" ON "ProvidentFundAccountTransaction"("accountId", "month", "type");

-- CreateIndex
CREATE UNIQUE INDEX "ProvidentFundAccountTransaction_accountId_mortgageMonthlyRe_key" ON "ProvidentFundAccountTransaction"("accountId", "mortgageMonthlyRepaymentId", "type");

-- CreateIndex
CREATE INDEX "LiabilityRepayment_familyId_date_idx" ON "LiabilityRepayment"("familyId", "date");

-- CreateIndex
CREATE INDEX "LiabilityRepayment_liabilityId_date_idx" ON "LiabilityRepayment"("liabilityId", "date");

-- CreateIndex
CREATE INDEX "LiabilitySnapshot_familyId_month_idx" ON "LiabilitySnapshot"("familyId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "LiabilitySnapshot_liabilityId_month_key" ON "LiabilitySnapshot"("liabilityId", "month");

-- CreateIndex
CREATE INDEX "InvestmentSnapshot_familyId_month_idx" ON "InvestmentSnapshot"("familyId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "InvestmentSnapshot_holdingId_month_key" ON "InvestmentSnapshot"("holdingId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyReview_familyId_month_key" ON "MonthlyReview"("familyId", "month");

-- CreateIndex
CREATE INDEX "RecurringCashflow_familyId_isActive_idx" ON "RecurringCashflow"("familyId", "isActive");

-- CreateIndex
CREATE INDEX "RecurringCashflow_familyId_kind_idx" ON "RecurringCashflow"("familyId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialSafetySettings_familyId_key" ON "FinancialSafetySettings"("familyId");

-- CreateIndex
CREATE INDEX "MonthlyReviewAction_familyId_month_idx" ON "MonthlyReviewAction"("familyId", "month");

-- CreateIndex
CREATE INDEX "MonthlyReviewAction_monthlyReviewId_status_idx" ON "MonthlyReviewAction"("monthlyReviewId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MemberHealthProfile_memberId_key" ON "MemberHealthProfile"("memberId");

-- CreateIndex
CREATE INDEX "BodyMeasurement_memberId_measuredAt_idx" ON "BodyMeasurement"("memberId", "measuredAt");

-- CreateIndex
CREATE INDEX "ExerciseLog_memberId_date_idx" ON "ExerciseLog"("memberId", "date");

-- CreateIndex
CREATE INDEX "StrengthExerciseMovement_exerciseLogId_sortOrder_idx" ON "StrengthExerciseMovement"("exerciseLogId", "sortOrder");

-- CreateIndex
CREATE INDEX "StrengthExerciseMovement_name_idx" ON "StrengthExerciseMovement"("name");

-- CreateIndex
CREATE INDEX "BloodGlucoseRecord_memberId_measuredAt_idx" ON "BloodGlucoseRecord"("memberId", "measuredAt");

-- CreateIndex
CREATE INDEX "BloodGlucoseRecord_memberId_context_measuredAt_idx" ON "BloodGlucoseRecord"("memberId", "context", "measuredAt");

-- CreateIndex
CREATE INDEX "Hba1cRecord_memberId_measuredAt_idx" ON "Hba1cRecord"("memberId", "measuredAt");

-- CreateIndex
CREATE INDEX "WeeklyHealthReview_memberId_weekStart_idx" ON "WeeklyHealthReview"("memberId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyHealthReview_memberId_weekStart_key" ON "WeeklyHealthReview"("memberId", "weekStart");

-- CreateIndex
CREATE INDEX "MedicationPlan_memberId_status_idx" ON "MedicationPlan"("memberId", "status");

-- CreateIndex
CREATE INDEX "MedicationDoseRecord_memberId_scheduledDate_idx" ON "MedicationDoseRecord"("memberId", "scheduledDate");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationDoseRecord_medicationId_scheduledDate_slotId_key" ON "MedicationDoseRecord"("medicationId", "scheduledDate", "slotId");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationInventoryEvent_doseRecordId_key" ON "MedicationInventoryEvent"("doseRecordId");

-- CreateIndex
CREATE INDEX "MedicationInventoryEvent_medicationId_occurredAt_idx" ON "MedicationInventoryEvent"("medicationId", "occurredAt");

-- CreateIndex
CREATE INDEX "HealthFollowup_memberId_scheduledAt_idx" ON "HealthFollowup"("memberId", "scheduledAt");

-- CreateIndex
CREATE INDEX "CalendarEvent_familyId_status_startDate_idx" ON "CalendarEvent"("familyId", "status", "startDate");

-- CreateIndex
CREATE INDEX "CalendarEvent_familyId_type_idx" ON "CalendarEvent"("familyId", "type");

-- CreateIndex
CREATE INDEX "CalendarEventParticipant_memberId_idx" ON "CalendarEventParticipant"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountSnapshot_accountId_date_key" ON "AccountSnapshot"("accountId", "date");

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyMember" ADD CONSTRAINT "FamilyMember_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyMember" ADD CONSTRAINT "FamilyMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_legacyPortfolioId_fkey" FOREIGN KEY ("legacyPortfolioId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountMonthlyProfit" ADD CONSTRAINT "AccountMonthlyProfit_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountTypeOption" ADD CONSTRAINT "AccountTypeOption_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategoryMapping" ADD CONSTRAINT "CategoryMapping_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategoryMapping" ADD CONSTRAINT "CategoryMapping_targetCategoryId_fkey" FOREIGN KEY ("targetCategoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentHolding" ADD CONSTRAINT "InvestmentHolding_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentHolding" ADD CONSTRAINT "InvestmentHolding_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Liability" ADD CONSTRAINT "Liability_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mortgage" ADD CONSTRAINT "Mortgage_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mortgage" ADD CONSTRAINT "Mortgage_liabilityId_fkey" FOREIGN KEY ("liabilityId") REFERENCES "Liability"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MortgageLoanPart" ADD CONSTRAINT "MortgageLoanPart_mortgageId_fkey" FOREIGN KEY ("mortgageId") REFERENCES "Mortgage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MortgageLoanRateVersion" ADD CONSTRAINT "MortgageLoanRateVersion_loanPartId_fkey" FOREIGN KEY ("loanPartId") REFERENCES "MortgageLoanPart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MortgageLoanPartRepayment" ADD CONSTRAINT "MortgageLoanPartRepayment_loanPartId_fkey" FOREIGN KEY ("loanPartId") REFERENCES "MortgageLoanPart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MortgageLoanPartRepayment" ADD CONSTRAINT "MortgageLoanPartRepayment_monthlyRepaymentId_fkey" FOREIGN KEY ("monthlyRepaymentId") REFERENCES "MortgageMonthlyRepayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MortgageMonthlyRepayment" ADD CONSTRAINT "MortgageMonthlyRepayment_mortgageId_fkey" FOREIGN KEY ("mortgageId") REFERENCES "Mortgage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvidentFundAccount" ADD CONSTRAINT "ProvidentFundAccount_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvidentFundAccount" ADD CONSTRAINT "ProvidentFundAccount_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MortgageProvidentFundParticipant" ADD CONSTRAINT "MortgageProvidentFundParticipant_mortgageId_fkey" FOREIGN KEY ("mortgageId") REFERENCES "Mortgage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MortgageProvidentFundParticipant" ADD CONSTRAINT "MortgageProvidentFundParticipant_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "ProvidentFundAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvidentFundContributionRate" ADD CONSTRAINT "ProvidentFundContributionRate_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "ProvidentFundAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvidentFundAccountTransaction" ADD CONSTRAINT "ProvidentFundAccountTransaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "ProvidentFundAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvidentFundAccountTransaction" ADD CONSTRAINT "ProvidentFundAccountTransaction_mortgageMonthlyRepaymentId_fkey" FOREIGN KEY ("mortgageMonthlyRepaymentId") REFERENCES "MortgageMonthlyRepayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiabilityRepayment" ADD CONSTRAINT "LiabilityRepayment_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiabilityRepayment" ADD CONSTRAINT "LiabilityRepayment_liabilityId_fkey" FOREIGN KEY ("liabilityId") REFERENCES "Liability"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiabilitySnapshot" ADD CONSTRAINT "LiabilitySnapshot_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiabilitySnapshot" ADD CONSTRAINT "LiabilitySnapshot_liabilityId_fkey" FOREIGN KEY ("liabilityId") REFERENCES "Liability"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentSnapshot" ADD CONSTRAINT "InvestmentSnapshot_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentSnapshot" ADD CONSTRAINT "InvestmentSnapshot_holdingId_fkey" FOREIGN KEY ("holdingId") REFERENCES "InvestmentHolding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyReview" ADD CONSTRAINT "MonthlyReview_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringCashflow" ADD CONSTRAINT "RecurringCashflow_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringCashflow" ADD CONSTRAINT "RecurringCashflow_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringCashflow" ADD CONSTRAINT "RecurringCashflow_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialSafetySettings" ADD CONSTRAINT "FinancialSafetySettings_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyReviewAction" ADD CONSTRAINT "MonthlyReviewAction_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyReviewAction" ADD CONSTRAINT "MonthlyReviewAction_monthlyReviewId_fkey" FOREIGN KEY ("monthlyReviewId") REFERENCES "MonthlyReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberHealthProfile" ADD CONSTRAINT "MemberHealthProfile_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberHealthProfile" ADD CONSTRAINT "MemberHealthProfile_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BodyMeasurement" ADD CONSTRAINT "BodyMeasurement_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BodyMeasurement" ADD CONSTRAINT "BodyMeasurement_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseLog" ADD CONSTRAINT "ExerciseLog_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseLog" ADD CONSTRAINT "ExerciseLog_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StrengthExerciseMovement" ADD CONSTRAINT "StrengthExerciseMovement_exerciseLogId_fkey" FOREIGN KEY ("exerciseLogId") REFERENCES "ExerciseLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BloodGlucoseRecord" ADD CONSTRAINT "BloodGlucoseRecord_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BloodGlucoseRecord" ADD CONSTRAINT "BloodGlucoseRecord_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hba1cRecord" ADD CONSTRAINT "Hba1cRecord_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hba1cRecord" ADD CONSTRAINT "Hba1cRecord_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyHealthReview" ADD CONSTRAINT "WeeklyHealthReview_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyHealthReview" ADD CONSTRAINT "WeeklyHealthReview_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationPlan" ADD CONSTRAINT "MedicationPlan_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationPlan" ADD CONSTRAINT "MedicationPlan_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationDoseRecord" ADD CONSTRAINT "MedicationDoseRecord_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationDoseRecord" ADD CONSTRAINT "MedicationDoseRecord_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationDoseRecord" ADD CONSTRAINT "MedicationDoseRecord_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "MedicationPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationInventoryEvent" ADD CONSTRAINT "MedicationInventoryEvent_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationInventoryEvent" ADD CONSTRAINT "MedicationInventoryEvent_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "MedicationPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationInventoryEvent" ADD CONSTRAINT "MedicationInventoryEvent_doseRecordId_fkey" FOREIGN KEY ("doseRecordId") REFERENCES "MedicationDoseRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthFollowup" ADD CONSTRAINT "HealthFollowup_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthFollowup" ADD CONSTRAINT "HealthFollowup_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEventParticipant" ADD CONSTRAINT "CalendarEventParticipant_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CalendarEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEventParticipant" ADD CONSTRAINT "CalendarEventParticipant_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountSnapshot" ADD CONSTRAINT "AccountSnapshot_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountSnapshot" ADD CONSTRAINT "AccountSnapshot_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
