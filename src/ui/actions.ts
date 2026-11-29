/** What the views can ask the app to do. The views never touch Firebase or the models directly. */
export interface Actions {
  chooseFile(): void;
  loadFile(file: File): Promise<void>;
  loadSample(file: string): Promise<void>;
  startOver(): void;
  /** Opens the consent sheet for the second opinion. Nothing is sent until its Send button is tapped. */
  openPassBConsent(): void;
  openQuestionsConsent(): void;
  retryPassA(index: number): void;
  readOnDevice(): void;
  useCloudOnly(): void;
  retryPassB(): void;
  save(redact: boolean): void;
  copy(text: string): Promise<boolean>;
  signIn(): void;
  signOut(): void;
  navigate(view: 'home' | 'judge' | 'history'): void;
}
