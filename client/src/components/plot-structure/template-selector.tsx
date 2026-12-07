import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import StructureGuide from './structure-guide';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { readTemplateSections } from "@shared/planning";
import { type PlotStructureTemplate } from '@shared/schema';

interface TemplateSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: number;
  onSelectTemplate: (template: PlotStructureTemplate) => Promise<void>;
}

export default function TemplateSelector({ 
  open, 
  onOpenChange, 
  projectId, 
  onSelectTemplate 
}: TemplateSelectorProps) {
  const { toast } = useToast();
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);

  // Fetch plot structure templates
  const { data: templates = [], isLoading, error } = useQuery<PlotStructureTemplate[]>({
    queryKey: ['/api/plot-templates']
  });
  
  // Handle errors
  useEffect(() => {
    if (error) {
      toast({
        title: 'Error',
        description: 'Failed to load plot structure templates',
        variant: 'destructive'
      });
      console.error('Failed to load templates:', error);
    }
  }, [error, toast]);

  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const select = (id: number) => {
    if (submitting.current) return;
    setSelectedTemplateId(id);
    setFailure(undefined);
  };
  const apply = async (template: PlotStructureTemplate) => {
    if (submitting.current) return;
    select(template.id);
    submitting.current = true;
    setBusy(true);
    try {
      await onSelectTemplate(template);
      onOpenChange(false);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Couldn’t confirm setup. Retry this template.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const selected = templates.find(template => template.id === selectedTemplateId);

  return (
    <Dialog open={open} onOpenChange={next => { if (!submitting.current) onOpenChange(next); }}>
      <DialogContent className="max-w-4xl h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Select Plot Structure Template</DialogTitle>
          <DialogDescription>
            Choose a template to structure your story. Read the guidance to compare approaches, or open a video guide. Watching is optional; you can choose without watching.
          </DialogDescription>
        </DialogHeader>
        
        <div className="min-h-0 flex-1 overflow-y-auto pr-4">
          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              {[1, 2, 3, 4].map((i) => (
                <Card key={i} className="border border-border">
                  <CardHeader>
                    <Skeleton className="h-6 w-48 mb-2" />
                    <Skeleton className="h-4 w-full" />
                  </CardHeader>
                  <CardContent>
                    <Skeleton className="h-20 w-full" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : templates.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-muted-foreground">No templates available. Please try again later.</p>
            </div>
          ) : (
            <fieldset disabled={busy} className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              <legend className="sr-only">Choose a plot structure</legend>
              {templates.map((template) => {
                const isSelected = selectedTemplateId === template.id;
                const sections = readTemplateSections(template.sections);
                return (
                  <Card 
                    key={template.id}
                    className={`border cursor-pointer hover:border-primary transition-colors ${
                      isSelected ? 'border-primary border-2' : 'border-border'
                    }`}
                    onClick={() => select(template.id)}
                  >
                    <CardHeader>
                      <CardTitle className="flex items-start gap-2">
                        <input
                          type="radio"
                          name="plot-structure-template"
                          id={`plot-template-${template.id}`}
                          value={template.id}
                          checked={isSelected}
                          onChange={() => select(template.id)}
                          className="mt-1 h-4 w-4 shrink-0 accent-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        />
                        <label htmlFor={`plot-template-${template.id}`} className="cursor-pointer">{template.name}</label>
                      </CardTitle>
                      <CardDescription>{template.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="text-sm space-y-4">
                      <StructureGuide templateType={template.templateType} name={template.name} />
                      <div>
                      <p className="mb-2 font-medium">Structure sections:</p>
                      <ul className="list-disc pl-5 space-y-1">
                        {!sections && <li>Template sections unavailable. Choose another template.</li>}
                        {sections?.slice(0, 3)
                          .map(section => (
                            <li key={section.key}>{section.title}</li>
                          ))}
                        {sections && sections.length > 3 && (
                          <li className="text-muted-foreground">
                            +{sections.length - 3} more sections
                          </li>
                        )}
                      </ul>
                      </div>
                    </CardContent>
                    <CardFooter className="pt-0 justify-end">
                      <Button 
                        variant="ghost" 
                        size="sm"
                        disabled={!sections}
                        aria-label={`Use ${template.name} template`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void apply(template);
                        }}
                      >
                        Use This Template
                      </Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </fieldset>
          )}
        </div>
        
        <p role="alert" className="text-sm text-destructive empty:hidden">{failure}</p>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={busy || !selected || !readTemplateSections(selected.sections)}
            onClick={() => selected && void apply(selected)}
          >
            {busy ? "Creating…" : failure ? "Retry setup" : "Apply Template"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
