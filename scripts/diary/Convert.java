import java.util.*;
import java.nio.file.*;
import com.intellij.openapi.application.*;
import com.intellij.openapi.project.*;
import com.intellij.psi.*;
import org.jetbrains.kotlin.j2k.*;
public class Convert implements ApplicationStarter {
 public String getCommandName(){return "cipherConvert";}
 public void main(List<String> args){
 try{
 var project=com.intellij.openapi.project.ex.ProjectManagerEx.getInstanceEx().newProject("Diary",Path.of("work").toAbsolutePath().toString(),true,false);
 com.intellij.util.indexing.DumbModeAccessType.RELIABLE_DATA_ONLY.ignoreDumbMode(()->{ try { ReadAction.run(()->{
 var files=new ArrayList<PsiElement>();
 for(String arg:args.subList(1,args.size())){
 var path=Path.of(arg);
 files.add(PsiFileFactory.getInstance(project).createFileFromText(path.getFileName().toString(),com.intellij.ide.highlighter.JavaFileType.INSTANCE, Files.readString(path)));
 }
 var results=new OldJavaToKotlinConverter(project,new ConverterSettings(true,false,false,false,false,false)).elementsToKotlin(files).getResults();
 for(int i=0;i<results.size();i++) Files.writeString(Path.of(args.get(i+1)+".kt"),results.get(i).getText());
 });
 }catch(Exception e){throw new RuntimeException(e);} }); System.exit(0);
 }catch(Throwable e){System.err.println("Conversion failed: "+e.getMessage());System.exit(1);}
 }
}




