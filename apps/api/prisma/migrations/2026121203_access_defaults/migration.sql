-- Preserve existing grants. Bootstrap explicitly assigns the first owner.
ALTER TABLE "User" ALTER COLUMN role SET DEFAULT 'MEMBER';
ALTER TABLE "FamilyMember" ALTER COLUMN role SET DEFAULT 'MEMBER';
